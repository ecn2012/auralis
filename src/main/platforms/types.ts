import type { ExternalContent, ExternalTrack, PlatformAccountInfo, PlatformCapabilities } from '../../shared/types'
import type { UrlDetection } from '../../shared/url-detect'

export interface OAuthTokens {
  accessToken: string
  refreshToken: string
  expiresAt: number | null
  scopes: string[]
}

export interface AuthContext {
  redirectUri: string
  state: string
  codeVerifier: string
  codeChallenge: string
}

export interface PlatformAdapter {
  id: string
  name: string
  description: string
  requiredEnv: string[]
  notes: string
  capabilities: PlatformCapabilities
  /** True when the adapter has a static credential (for example a developer token) instead of OAuth. */
  staticAuth?: boolean
  isConfigured(): boolean
  /** Returns the URL to open in the OAuth browser window. */
  buildAuthUrl?(ctx: AuthContext): string
  exchangeCode?(ctx: { code: string; redirectUri: string; codeVerifier: string }): Promise<OAuthTokens>
  refreshTokens?(tokens: OAuthTokens): Promise<OAuthTokens>
  fetchProfile?(tokens: OAuthTokens): Promise<PlatformAccountInfo>
  /** Authenticated metadata lookup. Returns null when the lookup is not possible. */
  resolveAuthenticated?(detection: UrlDetection, tokens: OAuthTokens): Promise<ExternalContent | null>
  /** Public (unauthenticated) metadata fallback using oEmbed or URL data. */
  resolvePublic?(detection: UrlDetection): Promise<ExternalContent | null>
  search?(query: string, tokens: OAuthTokens): Promise<ExternalTrack[]>
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

export async function fetchJson<T = any>(url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  const text = await res.text()
  let body: any = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }
  if (!res.ok) {
    const msg = body?.error?.message || body?.error_description || body?.error || `HTTP ${res.status}`
    throw new HttpError(res.status, typeof msg === 'string' ? msg : JSON.stringify(msg))
  }
  return body as T
}

export function parseIsoDuration(iso: string | undefined): number {
  if (!iso) return 0
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(iso)
  if (!m) return 0
  return Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0)
}

export function baseContent(partial: Partial<ExternalContent> & Pick<ExternalContent, 'platform' | 'type' | 'url' | 'title'>): ExternalContent {
  return {
    description: '',
    artworkUrl: null,
    authorName: '',
    tracks: [],
    importable: false,
    playable: false,
    downloadable: false,
    notes: '',
    ...partial
  }
}

export function streamOnlyNote(platformName: string): string {
  return `${platformName} streams are protected. Auralis can import the track information as a link and open it in ${platformName} for authorised playback. Auralis does not download or extract protected audio.`
}
