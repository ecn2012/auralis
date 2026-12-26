import { protocol } from 'electron'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { Readable } from 'node:stream'
import { extname } from 'node:path'

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml'
}

const AUDIO_EXT = new Set(['.mp3', '.wav', '.flac', '.aac', '.m4a', '.ogg', '.opus'])
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.svg'])

export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'auralis-media',
      privileges: { standard: false, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
    }
  ])
}

/** Converts an absolute file path into a URL served by the local media protocol. */
export function mediaUrlForPath(filePath: string): string {
  return `auralis-media://local/${encodeURIComponent(filePath)}`
}

/** Only media extensions are served through auralis-media; everything else is refused. */
export function isAllowedMediaPath(filePath: string): boolean {
  if (!filePath) return false
  const ext = extname(filePath).toLowerCase()
  return AUDIO_EXT.has(ext) || IMAGE_EXT.has(ext)
}

/** Serves local music files and cover art with HTTP range support (needed for seeking). */
export function handleMediaProtocol(): void {
  protocol.handle('auralis-media', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.host !== 'local') return new Response('Forbidden', { status: 403 })
      const filePath = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
      if (!filePath || !isAllowedMediaPath(filePath)) return new Response('Forbidden', { status: 403 })
      if (!existsSync(filePath)) return new Response('Not found', { status: 404 })
      const stat = statSync(filePath)
      if (!stat.isFile()) return new Response('Not found', { status: 404 })
      const type = MIME[extname(filePath).toLowerCase()] || 'application/octet-stream'
      const headers: Record<string, string> = {
        'Content-Type': type,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache'
      }
      const range = request.headers.get('range') || request.headers.get('Range')
      if (range) {
        const match = /bytes=(\d*)-(\d*)/.exec(range)
        let start = match && match[1] ? Number(match[1]) : 0
        let end = match && match[2] ? Number(match[2]) : stat.size - 1
        if (!Number.isFinite(start) || start < 0) start = 0
        if (!Number.isFinite(end) || end >= stat.size) end = stat.size - 1
        if (start > end || start >= stat.size) {
          return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } })
        }
        const stream = createReadStream(filePath, { start, end })
        return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
          status: 206,
          headers: {
            ...headers,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Content-Length': String(end - start + 1)
          }
        })
      }
      const stream = createReadStream(filePath)
      return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
        status: 200,
        headers: { ...headers, 'Content-Length': String(stat.size) }
      })
    } catch (err) {
      console.warn('[protocol] media request failed', (err as Error).message)
      return new Response('Media error', { status: 500 })
    }
  })
}
