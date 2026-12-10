import { describe, expect, it, vi } from 'vitest'
import { candidateDomains, createLogoReader, iconLinks } from './logo-reader.js'

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...Array.from({ length: 80 }, (_, index) => index)])

function page(html: string) {
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
}
function image() {
  return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } })
}

describe('candidateDomains', () => {
  it('maps known services and guesses the rest from the name', () => {
    expect(candidateDomains('Disney+')).toEqual(['disneyplus.com'])
    expect(candidateDomains('Netflix Premium')).toEqual(expect.arrayContaining(['netflixpremium.com', 'netflix.com']))
    expect(candidateDomains('x')).toEqual([])
  })
})

describe('iconLinks', () => {
  it('prefers apple touch icons and larger sizes, resolving relative paths', () => {
    const html = `<link rel="icon" href="/small.ico"><link rel="apple-touch-icon" sizes="180x180" href="/touch.png"><link rel="icon" sizes="32x32" href="//cdn.example.com/f.png"><link rel="mask-icon" href="/mask.svg">`
    expect(iconLinks(html, 'https://example.com/')).toEqual(['https://example.com/touch.png', 'https://cdn.example.com/f.png', 'https://example.com/small.ico'])
  })
})

describe('createLogoReader', () => {
  it('reads the page icon and returns it as a data URL', async () => {
    const fetcher = vi.fn(async (url: URL | string) => String(url).endsWith('/touch.png') ? image() : page('<link rel="apple-touch-icon" href="/touch.png">'))
    const reader = createLogoReader({ fetch: fetcher as unknown as typeof fetch, resolve: async () => ['93.184.216.34'] })
    const logo = await reader.find('Netflix')
    expect(logo?.domain).toBe('netflix.com')
    expect(logo?.dataUrl).toMatch(/^data:image\/png;base64,/)
  })

  it('never fetches hosts that resolve to private addresses', async () => {
    const fetcher = vi.fn()
    const reader = createLogoReader({ fetch: fetcher as unknown as typeof fetch, resolve: async () => ['10.0.0.5'] })
    expect(await reader.find('Netflix')).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('refuses a redirect into a private network', async () => {
    const resolve = vi.fn(async (host: string) => host === 'internal.test' ? ['127.0.0.1'] : ['93.184.216.34'])
    const fetcher = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://internal.test/secret' } }))
    const reader = createLogoReader({ fetch: fetcher as unknown as typeof fetch, resolve })
    expect(await reader.find('Netflix')).toBeNull()
    expect(fetcher.mock.calls.every(([url]) => !String(url).includes('internal.test'))).toBe(true)
  })

  it('rejects non-image responses', async () => {
    const fetcher = vi.fn(async () => page('<html>not an icon</html>'))
    const reader = createLogoReader({ fetch: fetcher as unknown as typeof fetch, resolve: async () => ['93.184.216.34'] })
    expect(await reader.find('Spotify')).toBeNull()
  })
})
