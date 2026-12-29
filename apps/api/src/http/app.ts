import { banClerkUser, clerkLiteMiddleware, clerkLiteUserId } from './clerk-lite.js'
import type { DatabaseSync } from 'node:sqlite'
import express, { type ErrorRequestHandler, type Express, type Request, type RequestHandler, type Response } from 'express'
import { ZodError, z } from 'zod'
import { goldPriceSources } from '@kinsen/budget-domain'
import { defaultGoldPriceReader, type GoldPriceReader } from '../services/gold-price-reader.js'
import { BudgetValidationError, SnapshotConflictError, SqliteBudgetRepository, syncDocumentKeys } from '../repositories/sqlite-budget-repository.js'
import { defaultLogoReader, type LogoReader } from '../services/logo-reader.js'
import { HttpError } from './errors.js'
import { plannedExpenseSchema, saveBudgetSchema, snapshotSchema, transactionSchema } from './schemas.js'


const syncDocumentData = {
  subscriptions: z.array(z.record(z.string(), z.unknown())).max(2_000),
  preferences: z.record(z.string(), z.unknown()),
  'bank-email': z.record(z.string(), z.unknown()),
} satisfies Record<(typeof syncDocumentKeys)[number], z.ZodType>

export type ApiAuthProvider = {
  middleware: RequestHandler
  getUserId: (request: Request) => string | null
}

export type ApiAccountActions = {
  deactivateUser: (userId: string) => Promise<void>
}

const clerkAccountActions: ApiAccountActions = {
  deactivateUser: banClerkUser,
}


function clerkAuthProvider(): ApiAuthProvider {
  return {
    middleware: clerkLiteMiddleware(process.env.CLERK_PUBLISHABLE_KEY ?? process.env.VITE_CLERK_PUBLISHABLE_KEY),
    getUserId: clerkLiteUserId,
  }
}
export function createApiApp(
  database: DatabaseSync,
  auth: ApiAuthProvider = clerkAuthProvider(),
  accountActions: ApiAccountActions = clerkAccountActions,
  goldPrices: GoldPriceReader = defaultGoldPriceReader,
  logos: LogoReader = defaultLogoReader,
  allowedUserIds: ReadonlySet<string> | null = null,
): Express {
  const app = express()
  app.use(auth.middleware)
  app.disable('x-powered-by')
  app.use(express.json({ limit: '4mb' }))

  app.get('/api/health', (_request, response) => {
    database.prepare('SELECT 1').get()
    response.json({ status: 'ok', database: 'ok' })
  })

  app.use('/api', (request, response, next) => {
    const userId = auth.getUserId(request)
    if (!userId) {
      response.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to access your budget.' } })
      return
    }
    if (allowedUserIds && !allowedUserIds.has(userId)) {
      response.status(403).json({ error: { code: 'ACCOUNT_NOT_ALLOWED', message: 'This account does not have access to this server.' } })
      return
    }
    response.locals.repository = new SqliteBudgetRepository(database, userId)
    next()
  })
  app.get('/api/gold-prices', async (request, response) => {
    const source = z.enum(goldPriceSources).parse(request.query.source)
    const prices = await goldPrices.getPrices(source)
    response.set('Cache-Control', 'no-store').json(prices)
  })
  app.get('/api/subscription-logo', async (request, response) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(80) }).parse(request.query)
    const logo = await logos.find(name)
    if (!logo) throw new HttpError(404, 'LOGO_NOT_FOUND', 'No logo found for that name.')
    response.set('Cache-Control', 'private, max-age=86400').json(logo)
  })
  app.get('/api/assets', (_request, response) => {
    response.set('Cache-Control', 'no-store').json(accountOf(response).getAssetSnapshot())
  })
  app.put('/api/assets', (request, response) => {
    const body = parseBody(z.object({
      baseRevision: z.number().int().min(0),
      data: z.object({
        assets: z.array(z.record(z.string(), z.unknown())),
        assetEntries: z.array(z.record(z.string(), z.unknown())),
        valuations: z.array(z.record(z.string(), z.unknown())),
        liabilities: z.array(z.record(z.string(), z.unknown())),
        liabilityEntries: z.array(z.record(z.string(), z.unknown())),
      }),
    }), request.body)
    const revision = accountOf(response).saveAssetSnapshot(body.data, body.baseRevision)
    if (revision === null) throw new HttpError(409, 'ASSETS_REVISION_MISMATCH', 'Assets changed on another device. Sync and try again.')
    response.json({ revision })
  })
  app.get('/api/electricity', (_request, response) => {
    response.set('Cache-Control', 'no-store').json(accountOf(response).getElectricitySnapshot())
  })
  app.put('/api/electricity', (request, response) => {
    const body = parseBody(z.object({
      baseRevision: z.number().int().min(0),
      data: z.array(z.record(z.string(), z.unknown())).max(20_000),
    }), request.body)
    const revision = accountOf(response).saveElectricitySnapshot(body.data, body.baseRevision)
    if (revision === null) throw new HttpError(409, 'ELECTRICITY_REVISION_MISMATCH', 'PLN readings changed on another device. Sync and try again.')
    response.json({ revision })
  })
  app.get('/api/sync/:key', (request, response) => {
    const key = z.enum(syncDocumentKeys).parse(request.params.key)
    response.set('Cache-Control', 'no-store').json(accountOf(response).getSyncDocument(key))
  })
  app.put('/api/sync/:key', (request, response) => {
    const key = z.enum(syncDocumentKeys).parse(request.params.key)
    const body = parseBody(z.object({ baseRevision: z.number().int().min(0), data: syncDocumentData[key] }), request.body)
    const revision = accountOf(response).saveSyncDocument(key, body.data, body.baseRevision)
    if (revision === null) throw new HttpError(409, 'SYNC_REVISION_MISMATCH', 'This changed on another device. Sync and try again.')
    response.json({ revision })
  })
  app.get('/api/budget', (_request, response) => {
    response.json({ snapshot: accountOf(response).getSnapshot(), dataGeneration: accountOf(response).getDataGeneration() })
  })
  app.delete('/api/account/data', (_request, response) => {
    requireDataGeneration(_request, response)
    response.json({ dataGeneration: accountOf(response).resetAccountData() })
  })

  app.post('/api/account/deactivate', async (request, response) => {
    const userId = auth.getUserId(request)
    if (!userId) {
      response.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to access your budget.' } })
      return
    }
    await accountActions.deactivateUser(userId)
    response.status(204).end()
  })


  app.post('/api/budget/import', (request, response) => {
    requireDataGeneration(request, response)
    const snapshot = parseBody(snapshotSchema, request.body)
    const imported = accountOf(response).importIfEmpty(snapshot)
    response.status(imported ? 201 : 200).json({ snapshot: accountOf(response).getSnapshot(), imported })
  })

  // Used only after the user chooses this device's copy over a conflicting server budget.
  app.put('/api/budget/snapshot', (request, response) => {
    requireDataGeneration(request, response)
    const snapshot = parseBody(snapshotSchema, request.body)
    response.json({ snapshot: accountOf(response).replaceSnapshot(snapshot) })
  })

  app.put('/api/budget', (request, response) => {
    requireDataGeneration(request, response)
    const body = parseBody(saveBudgetSchema, request.body)
    accountOf(response).saveBudget(body.period, body.categories)
    response.json({ snapshot: accountOf(response).getSnapshot() })
  })

  app.put('/api/planned-expenses/:id', (request, response) => {
    requireDataGeneration(request, response)
    const expense = parseBody(plannedExpenseSchema, request.body)
    if (expense.id !== request.params.id) throw new HttpError(400, 'ID_MISMATCH', 'The URL id must match the planned expense id.')
    accountOf(response).savePlannedExpense(expense)
    response.json({ snapshot: accountOf(response).getSnapshot() })
  })

  app.delete('/api/planned-expenses/:id', (request, response) => {
    requireDataGeneration(request, response)
    accountOf(response).deletePlannedExpense(request.params.id ?? '')
    response.status(204).end()
  })

  app.put('/api/transactions/:id', (request, response) => {
    requireDataGeneration(request, response)
    const transaction = parseBody(transactionSchema, request.body)
    if (transaction.id !== request.params.id) throw new HttpError(400, 'ID_MISMATCH', 'The URL id must match the transaction id.')
    accountOf(response).saveTransaction(transaction)
    response.json({ snapshot: accountOf(response).getSnapshot() })
  })

  app.delete('/api/transactions/:id', (request, response) => {
    requireDataGeneration(request, response)
    accountOf(response).deleteTransaction(request.params.id ?? '')
    response.status(204).end()
  })

  app.use('/api', (_request, response) => {
    response.status(404).json({ error: { code: 'NOT_FOUND', message: 'API endpoint not found.' } })
  })

  const errorHandler: ErrorRequestHandler = (error: unknown, request: Request, response: Response, next) => {
    if (response.headersSent) return next(error)
    if (error instanceof HttpError) {
      response.status(error.status).json({ error: { code: error.code, message: error.message } })
      return
    }
    if (error instanceof ZodError) {
      response.status(400).json({ error: { code: 'INVALID_REQUEST', message: error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ') } })
      return
    }
    if (error instanceof BudgetValidationError) {
      response.status(400).json({ error: { code: 'INVALID_BUDGET', message: error.message } })
      return
    }
    if (error instanceof SnapshotConflictError) {
      response.status(409).json({ error: { code: 'SNAPSHOT_CONFLICT', message: error.message } })
      return
    }
    if (typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.parse.failed') {
      response.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON.' } })
      return
    }
    console.error('Unhandled API request error', request.method, request.route?.path ?? '<unmatched>', error)
    response.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'The API could not complete the request.' } })
  }
  app.use(errorHandler)

  return app
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  return schema.parse(body)
}
/** The signed-in account's data, set by the auth guard on every /api route except health. */
function accountOf(response: Response): SqliteBudgetRepository {
  return response.locals.repository as SqliteBudgetRepository
}
function requireDataGeneration(request: Request, response: Response): void {
  const rawGeneration = request.get('x-kinsen-data-generation')
  const generation = Number(rawGeneration)
  if (!rawGeneration || !/^(0|[1-9]\d*)$/.test(rawGeneration) || !Number.isSafeInteger(generation)) {
    throw new HttpError(428, 'DATA_GENERATION_REQUIRED', 'A current account data generation is required for this change.')
  }
  if (generation !== accountOf(response).getDataGeneration()) {
    throw new HttpError(409, 'DATA_GENERATION_MISMATCH', 'Account data changed in another session. Reload before saving.')
  }
}

