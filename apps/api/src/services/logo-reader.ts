import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'

export interface SubscriptionLogo {
  /** Site the icon came from, e.g. netflix.com. */
  domain: string
  /** Self-contained image so the app can show it offline and sync it with the subscription. */
  dataUrl: string
}

export interface LogoReader {
  /** Finds an icon for a service name, or null when nothing trustworthy turns up. */
  find(name: string): Promise<SubscriptionLogo | null>
}

/** Services whose site is not simply `<name>.com`. */
const knownDomains: Record<string, string> = {
  'playstation plus': 'playstation.com', 'ps plus': 'playstation.com', playstation: 'playstation.com',
  'disney+': 'disneyplus.com', 'disney plus': 'disneyplus.com', hotstar: 'hotstar.com',
  'youtube premium': 'youtube.com', 'youtube music': 'music.youtube.com', youtube: 'youtube.com',
  icloud: 'icloud.com', 'apple music': 'music.apple.com', 'apple tv': 'tv.apple.com', 'apple one': 'apple.com',
  chatgpt: 'chatgpt.com', 'chatgpt plus': 'chatgpt.com', claude: 'claude.ai',
  'amazon prime': 'primevideo.com', 'prime video': 'primevideo.com',
  'hbo max': 'max.com', max: 'max.com', 'google one': 'one.google.com', 'microsoft 365': 'microsoft.com',
  'office 365': 'microsoft.com', 'xbox game pass': 'xbox.com', 'nintendo online': 'nintendo.com',
  vidio: 'vidio.com', 'wetv': 'wetv.vip', iqiyi: 'iq.com', viu: 'viu.com', 'tv+': 'tvplus.com',
  gopay: 'gopay.co.id', 'go-jek': 'gojek.com', gojek: 'gojek.com', grab: 'grab.com',
  'indihome': 'indihome.co.id', telkomsel: 'telkomsel.com', 'first media': 'firstmedia.com',
}

const timeoutMs = 4_000
const maxPageBytes = 512 * 1024
const maxImageBytes = 96 * 1024
const maxRedirects = 3
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon'])

export type LogoReaderDeps = {
  fetch?: typeof fetch
  /** Resolves every address a host points at; used to refuse private networks. */
  resolve?: (hostname: string) => Promise<string[]>
}

export function candidateDomains(name: string): string[] {
  const cleaned = name.trim().toLowerCase().replace(/\s+/g, ' ')
  const known = knownDomains[cleaned]
  if (known) return [known]
  const slug = cleaned.replace(/[^a-z0-9]/g, '')
  if (slug.length < 2 || slug.length > 40) return []
  // The first word alone covers "Netflix Premium" and "Spotify Family".
  const first = cleaned.split(' ')[0]?.replace(/[^a-z0-9]/g, '') ?? ''
  const knownFirst = knownDomains[first]
  const slugs = [...new Set([slug, first].filter((value) => value.length >= 2))]
  return [...new Set([...(knownFirst ? [knownFirst] : []), ...slugs.flatMap((value) => [`${value}.com`, `${value}.id`, `${value}.co.id`])])]
}

function isPrivateAddress(address: string): boolean {
  const version = isIP(address)
  if (version === 4) {
    const [a = 0, b = 0] = address.split('.').map(Number)
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
  }
  if (version === 6) {
    const lower = address.toLowerCase()
    if (lower.startsWith('::ffff:')) return isPrivateAddress(lower.slice(7))
    return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower)
  }
  return true
}

export function createLogoReader(deps: LogoReaderDeps = {}): LogoReader {
  const doFetch = deps.fetch ?? fetch
  const resolve = deps.resolve ?? (async (hostname) => (await dnsLookup(hostname, { all: true })).map((entry) => entry.address))

  async function assertPublicHost(hostname: string): Promise<void> {
    if (isIP(hostname)) throw new Error('IP addresses are not fetched')
    const addresses = await resolve(hostname)
    if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error('Host is not public')
  }

  /** GET that re-checks every redirect hop against the public-host rule and caps the body size. */
  async function get(url: string, limit: number): Promise<{ finalUrl: string; type: string; bytes: Uint8Array } | null> {
    let current = url
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const target = new URL(current)
      if (target.protocol !== 'https:' && target.protocol !== 'http:') return null
      await assertPublicHost(target.hostname)
      const response = await doFetch(target, {
        redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KinsenLogoFetcher/1.0)', Accept: 'text/html,image/*;q=0.9' },
      })
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        if (!location) return null
        current = new URL(location, target).toString()
        continue
      }
      if (!response.ok || !response.body) return null
      const declared = Number(response.headers.get('content-length') ?? 0)
      if (declared > limit) return null
      const chunks: Uint8Array[] = []
      let total = 0
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        total += chunk.byteLength
        if (total > limit) return null
        chunks.push(chunk)
      }
      const bytes = new Uint8Array(total)
      let offset = 0
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
      return { finalUrl: current, type: (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase(), bytes }
    }
    return null
  }

  async function fetchImage(url: string): Promise<string | null> {
    const result = await get(url, maxImageBytes)
    if (!result || result.bytes.byteLength < 64) return null
    const type = sniffImageType(result.bytes) ?? (imageTypes.has(result.type) ? result.type : null)
    if (!type) return null
    return `data:${type};base64,${Buffer.from(result.bytes).toString('base64')}`
  }

  async function iconUrls(domain: string): Promise<string[]> {
    const origin = `https://${domain}`
    const urls: string[] = []
    try {
      const page = await get(`${origin}/`, maxPageBytes)
      if (page && page.type.includes('html')) urls.push(...iconLinks(new TextDecoder().decode(page.bytes), page.finalUrl))
    } catch { /* fall through to well-known paths */ }
    urls.push(`${origin}/apple-touch-icon.png`, `${origin}/favicon.ico`)
    return [...new Set(urls)]
  }

  return {
    async find(name) {
      for (const domain of candidateDomains(name)) {
        try {
          for (const url of (await iconUrls(domain)).slice(0, 6)) {
            try {
              const dataUrl = await fetchImage(url)
              if (dataUrl) return { domain, dataUrl }
            } catch { /* try the next icon */ }
          }
        } catch { /* try the next domain */ }
      }
      return null
    },
  }
}

/** Icon `<link>` targets, best first: Apple touch icons and larger sizes before plain favicons. */
export function iconLinks(html: string, baseUrl: string): string[] {
  const found: { url: string; score: number }[] = []
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attr = (attribute: string) => new RegExp(`\\b${attribute}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)
    const rel = (attr('rel')?.[1] ?? attr('rel')?.[2] ?? '').toLowerCase()
    const href = attr('href')?.[1] ?? attr('href')?.[2]
    if (!href || !/\bicon\b|apple-touch-icon/.test(rel) || /mask-icon/.test(rel)) continue
    const size = Number(/(\d+)x\d+/.exec(attr('sizes')?.[1] ?? attr('sizes')?.[2] ?? '')?.[1] ?? 0)
    try {
      found.push({ url: new URL(href.trim(), baseUrl).toString(), score: (rel.includes('apple-touch-icon') ? 1000 : 0) + Math.min(size, 512) })
    } catch { /* ignore malformed href */ }
  }
  return found.sort((left, right) => right.score - left.score).map((entry) => entry.url)
}

function sniffImageType(bytes: Uint8Array): string | null {
  const startsWith = (...signature: number[]) => signature.every((value, index) => bytes[index] === value)
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (startsWith(0x47, 0x49, 0x46, 0x38)) return 'image/gif'
  if (startsWith(0x00, 0x00, 0x01, 0x00)) return 'image/x-icon'
  if (startsWith(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp'
  return null
}

export const defaultLogoReader: LogoReader = createLogoReader()
