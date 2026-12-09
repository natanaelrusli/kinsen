import type { Request, RequestHandler } from 'express'
import type { createRemoteJWKSet, jwtVerify } from 'jose'

// Lightweight Clerk session-token verification. Replaces @clerk/express, whose import
// graph costs ~20 MB of RSS. `jose` is loaded lazily on the first authenticated request.
const userIds = new WeakMap<Request, string | null>()

function frontendApiHost(publishableKey: string): string {
  const encoded = publishableKey.replace(/^pk_(live|test)_/, '')
  return Buffer.from(encoded, 'base64').toString('utf8').replace(/\$$/, '')
}

export function clerkLiteMiddleware(publishableKey: string | undefined): RequestHandler {
  if (!publishableKey) throw new Error('CLERK_PUBLISHABLE_KEY is required.')
  const issuer = `https://${frontendApiHost(publishableKey)}`
  let jose: { createRemoteJWKSet: typeof createRemoteJWKSet; jwtVerify: typeof jwtVerify } | undefined
  let jwks: ReturnType<typeof createRemoteJWKSet> | undefined

  return async (request, _response, next) => {
    userIds.set(request, null)
    const header = request.headers.authorization
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined
    if (!token) return next()
    try {
      jose ??= await import('jose')
      jwks ??= jose.createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))
      const { payload } = await jose.jwtVerify(token, jwks, { issuer, clockTolerance: 5 })
      userIds.set(request, typeof payload.sub === 'string' ? payload.sub : null)
    } catch {
      userIds.set(request, null)
    }
    next()
  }
}

export function clerkLiteUserId(request: Request): string | null {
  return userIds.get(request) ?? null
}

export async function banClerkUser(userId: string): Promise<void> {
  const secret = process.env.CLERK_SECRET_KEY
  if (!secret) throw new Error('CLERK_SECRET_KEY is missing.')
  const response = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(userId)}/ban`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}` },
  })
  if (!response.ok) throw new Error(`Clerk ban failed with status ${response.status}.`)
}
