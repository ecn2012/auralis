import { safeStorage, type BrowserWindow } from 'electron'
import type { Db } from '../db'
import type { ExternalContent, ExternalTrack, PlatformStatus, Song } from '../../shared/types'
import { detectUrl, audioExtension, PLATFORM_NAMES, type UrlDetection } from '../../shared/url-detect'
import { appleMusicAdapter } from './applemusic'
import { audiomackAdapter } from './audiomack'
import { soundcloudAdapter } from './soundcloud'
import { spotifyAdapter } from './spotify'
import { youtubeAdapter } from './youtube'
import { runOAuthFlow } from './oauth'
import { baseContent, fetchJson, type OAuthTokens, type PlatformAdapter } from './types'

export const ADAPTERS: PlatformAdapter[] = [spotifyAdapter, youtubeAdapter, soundcloudAdapter, appleMusicAdapter, audiomackAdapter]
const ADAPTER_MAP = new Map(ADAPTERS.map((a) => [a.id, a]))

interface PlatformRow {
  platform: string
  account_id: string | null
  display_name: string
  email: string
  avatar_url: string | null
  access_token: string
  refresh_token: string
  expires_at: number | null
  scopes: string
  connected_at: number
  status: string
}

function encrypt(value: string): string {
  if (!value) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(value).toString('base64')
  } catch {}
  return 'b64:' + Buffer.from(value).toString('base64')
}

function decrypt(value: string): string {
  if (!value) return ''
  try {
    if (value.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'))
    if (value.startsWith('b64:')) return Buffer.from(value.slice(4), 'base64').toString('utf8')
  } catch {}
  return ''
}

export class PlatformManager {
  constructor(
    private db: Db,
    private onChanged: () => void
  ) {}

  private row(platform: string): PlatformRow | undefined {
    return this.db.get<PlatformRow>('SELECT * FROM platform_accounts WHERE platform = ?', [platform])
  }

  private saveRow(platform: string, data: { tokens: OAuthTokens; profile?: { displayName: string; email: string; avatarUrl: string | null }; accountId?: string | null }): void {
    const existing = this.row(platform)
    this.db.run(
      `INSERT INTO platform_accounts (platform, account_id, display_name, email, avatar_url, access_token, refresh_token, expires_at, scopes, connected_at, status)
       VALUES (?,?,?,?,?,?,?,?,?,?, 'connected')
       ON CONFLICT(platform) DO UPDATE SET account_id=excluded.account_id, display_name=excluded.display_name, email=excluded.email,
       avatar_url=excluded.avatar_url, access_token=excluded.access_token, refresh_token=excluded.refresh_token, expires_at=excluded.expires_at,
       scopes=excluded.scopes, connected_at=excluded.connected_at, status='connected'`,
      [
        platform,
        data.accountId ?? null,
        data.profile?.displayName ?? existing?.display_name ?? '',
        data.profile?.email ?? existing?.email ?? '',
        data.profile?.avatarUrl ?? existing?.avatar_url ?? null,
        encrypt(data.tokens.accessToken),
        encrypt(data.tokens.refreshToken),
        data.tokens.expiresAt,
        data.tokens.scopes.join(' '),
        Date.now()
      ]
    )
    this.onChanged()
  }

  private tokensFor(platform: string): OAuthTokens | null {
    const r = this.row(platform)
    if (!r) return null
    return {
      accessToken: decrypt(r.access_token),
      refreshToken: decrypt(r.refresh_token),
      expiresAt: r.expires_at,
      scopes: r.scopes.split(' ').filter(Boolean)
    }
  }

  private async validTokens(platform: string): Promise<OAuthTokens | null> {
    const adapter = ADAPTER_MAP.get(platform)
    if (!adapter) return null
    if (adapter.staticAuth) {
      if (!adapter.isConfigured()) return null
      return { accessToken: (process.env.AURALIS_APPLE_MUSIC_DEVELOPER_TOKEN || '').trim(), refreshToken: '', expiresAt: null, scopes: [] }
    }
    const tokens = this.tokensFor(platform)
    if (!tokens) return null
    if (tokens.expiresAt && Date.now() > tokens.expiresAt - 60_000 && tokens.refreshToken && adapter.refreshTokens) {
      try {
        const refreshed = await adapter.refreshTokens(tokens)
        this.saveRow(platform, { tokens: refreshed, profile: this.profileFromRow(platform) ?? undefined, accountId: this.row(platform)?.account_id })
        return refreshed
      } catch (err) {
        console.warn(`[platforms] token refresh failed for ${platform}:`, (err as Error).message)
        this.db.run("UPDATE platform_accounts SET status = 'expired' WHERE platform = ?", [platform])
        this.onChanged()
        throw new Error(`${adapter.name} session expired. Reconnect ${adapter.name} in Settings → Connected Platforms.`)
      }
    }
    return tokens
  }

  private profileFromRow(platform: string): PlatformStatus['account'] {
    const r = this.row(platform)
    if (!r) return null
    return { displayName: r.display_name || 'Connected account', email: r.email || '', avatarUrl: r.avatar_url || null }
  }

  listStatuses(): PlatformStatus[] {
    return ADAPTERS.map((adapter) => {
      const r = this.row(adapter.id)
      const configured = adapter.isConfigured()
      let state: PlatformStatus['state'] = 'disconnected'
      let connected = false
      if (r) {
        connected = true
        state = r.status === 'expired' ? 'expired' : 'connected'
      } else if (!configured && adapter.requiredEnv.length > 0) {
        state = 'needs-config'
      } else if (adapter.id === 'audiomack') {
        state = 'link-only'
      }
      return {
        id: adapter.id,
        name: adapter.name,
        description: adapter.description,
        capabilities: adapter.capabilities,
        configured,
        connected,
        state,
        account: r ? this.profileFromRow(adapter.id) : null,
        requiredEnv: adapter.requiredEnv,
        notes: adapter.notes,
        connectedAt: r ? r.connected_at : null
      }
    })
  }

  async connect(platform: string, parent: BrowserWindow | null): Promise<PlatformStatus> {
    const adapter = ADAPTER_MAP.get(platform)
    if (!adapter) throw new Error('Unknown platform.')
    if (!adapter.isConfigured()) {
      throw new Error(`${adapter.name} needs ${adapter.requiredEnv.join(' and ')} in your .env file (or environment) before it can connect.`)
    }
    if (adapter.staticAuth) {
      const token = (process.env.AURALIS_APPLE_MUSIC_DEVELOPER_TOKEN || '').trim()
      this.saveRow(platform, {
        tokens: { accessToken: token, refreshToken: '', expiresAt: null, scopes: [] },
        profile: { displayName: 'Apple Music catalog', email: '', avatarUrl: null }
      })
      return this.listStatuses().find((s) => s.id === platform)!
    }
    const { code, redirectUri, codeVerifier } = await runOAuthFlow(adapter, parent)
    const tokens = await adapter.exchangeCode!({ code, redirectUri, codeVerifier })
    let profile: { displayName: string; email: string; avatarUrl: string | null } | undefined
    if (adapter.fetchProfile) {
      try {
        profile = await adapter.fetchProfile(tokens)
      } catch (err) {
        console.warn('[platforms] profile fetch failed', err)
      }
    }
    this.saveRow(platform, { tokens, profile })
    return this.listStatuses().find((s) => s.id === platform)!
  }

  disconnect(platform: string): void {
    this.db.run('DELETE FROM platform_accounts WHERE platform = ?', [platform])
    this.onChanged()
  }

  /** Direct audio URL lookup: verifies that the link points to an audio resource. */
  private async resolveDirect(detection: UrlDetection): Promise<ExternalContent> {
    const base = baseContent({
      platform: 'direct',
      type: 'track',
      url: detection.normalizedUrl,
      title: decodeURIComponent(detection.id || 'Audio file'),
      downloadable: true,
      importable: false,
      notes: 'Direct audio link. Use Download to save this file to your Downloads folder and add it to your library.'
    })
    const ext = audioExtension(detection.normalizedUrl)
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 12000)
      const res = await fetch(detection.normalizedUrl, { method: 'GET', headers: { Range: 'bytes=0-0' }, signal: controller.signal, redirect: 'follow' })
      clearTimeout(timer)
      try {
        await res.body?.cancel()
      } catch {}
      if (!res.ok && res.status !== 206 && res.status !== 416) {
        throw new Error(`The server returned HTTP ${res.status}.`)
      }
      const type = (res.headers.get('content-type') || '').toLowerCase()
      const contentRange = res.headers.get('content-range')
      const total = contentRange ? Number(contentRange.split('/')[1]) : Number(res.headers.get('content-length') || 0)
      if (!type.startsWith('audio/') && !type.includes('octet-stream') && !ext) {
        throw new Error(`This link is not an audio file (content type: ${type || 'unknown'}).`)
      }
      if (!type.startsWith('audio/') && !ext) {
        throw new Error('This link does not point to a supported audio file.')
      }
      base.tracks = [
        {
          title: base.title.replace(/\.[a-z0-9]+$/i, ''),
          artist: new URL(detection.normalizedUrl).hostname,
          album: '',
          duration: 0,
          artworkUrl: null,
          externalId: detection.normalizedUrl,
          externalUrl: detection.normalizedUrl,
          streamOnly: false
        }
      ]
      base.authorName = new URL(detection.normalizedUrl).hostname
      base.description = `${type || 'audio'}${total ? ` · ${(total / 1048576).toFixed(1)} MB` : ''}`
    } catch (err) {
      base.tracks = []
      base.notes = `Could not verify this audio link: ${(err as Error).message}`
    }
    return base
  }

  async resolveUrl(input: string): Promise<ExternalContent> {
    const detection = detectUrl(input)
    if (detection.platform === 'unknown') {
      return baseContent({
        platform: 'unknown',
        type: 'unknown',
        url: input,
        title: 'Unsupported link',
        notes: 'Auralis could not recognise this link. Supported: Spotify, YouTube Music, SoundCloud, Apple Music, Audiomack and direct audio URLs (.mp3, .wav, .flac, .m4a, .aac, .ogg, .opus).'
      })
    }
    if (detection.platform === 'direct') return this.resolveDirect(detection)

    const adapter = ADAPTER_MAP.get(detection.platform)!
    let tokens: OAuthTokens | null = null
    if (this.row(adapter.id) || (adapter.staticAuth && adapter.isConfigured())) {
      try {
        tokens = await this.validTokens(adapter.id)
      } catch (err) {
        // Token refresh failed: fall back to public metadata and surface the message in notes.
        const content = adapter.resolvePublic ? await adapter.resolvePublic(detection) : null
        if (content) {
          content.notes = `${(err as Error).message} Showing public information only.`
          return content
        }
        throw err
      }
    }
    if (tokens && adapter.resolveAuthenticated) {
      try {
        const content = await adapter.resolveAuthenticated(detection, tokens)
        if (content) return content
      } catch (err) {
        console.warn(`[platforms] ${adapter.id} resolve failed, trying public:`, (err as Error).message)
        if (adapter.resolvePublic) {
          const content = await adapter.resolvePublic(detection)
          if (content) {
            content.notes = `Could not load full details (${(err as Error).message}). ${content.notes}`
            return content
          }
        }
        throw new Error(`Could not load this ${PLATFORM_NAMES[adapter.id] || adapter.name} link: ${(err as Error).message}`)
      }
    }
    if (adapter.resolvePublic) {
      const content = await adapter.resolvePublic(detection)
      if (content) return content
    }
    return baseContent({ platform: adapter.id, type: detection.type, url: detection.normalizedUrl, title: detection.label, notes: adapter.notes })
  }

  async search(platform: string, query: string): Promise<ExternalTrack[]> {
    const adapter = ADAPTER_MAP.get(platform)
    if (!adapter) throw new Error('Unknown platform.')
    if (!adapter.search) throw new Error(`${adapter.name} does not support search.`)
    const tokens = await this.validTokens(platform)
    if (!tokens) throw new Error(`Connect ${adapter.name} in Settings to search it.`)
    return adapter.search(query.trim(), tokens)
  }

  /** Imports resolved content into the local library. Returns the created song and playlist ids. */
  importContent(
    content: ExternalContent,
    library: {
      addExternalSong(track: ExternalTrack, platform: string, externalUrl?: string): Song
      createPlaylist(name: string, songIds: number[], opts: Record<string, unknown>): { id: number }
      addSongsToPlaylist(id: number, songIds: number[]): void
      getSong(id: number): Song | null
    }
  ): { songIds: number[]; playlistId: number | null } {
    if (!content.importable || !content.tracks.length) {
      throw new Error(content.notes || 'This content cannot be imported.')
    }
    const existingPl = content.url
      ? this.db.get<{ id: number }>('SELECT id FROM playlists WHERE platform = ? AND external_url = ? AND deleted = 0', [content.platform, content.url])
      : undefined
    const songIds = content.tracks.map((t) => library.addExternalSong(t, content.platform, t.externalUrl).id)
    if (content.tracks.length > 1 || content.type === 'playlist' || content.type === 'album') {
      if (existingPl) {
        library.addSongsToPlaylist(existingPl.id, songIds)
        return { songIds, playlistId: existingPl.id }
      }
      const pl = library.createPlaylist(content.title, songIds, {
        description: content.description,
        coverUrl: content.artworkUrl,
        source: 'platform',
        platform: content.platform,
        externalUrl: content.url
      })
      return { songIds, playlistId: pl.id }
    }
    return { songIds, playlistId: null }
  }
}

export { fetchJson }
