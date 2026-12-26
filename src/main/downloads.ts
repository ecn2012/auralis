import { app } from 'electron'
import { createWriteStream, existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { Db } from './db'
import type { LibraryManager } from './library'
import type { DownloadItem, DownloadStartOptions } from '../shared/types'
import { audioExtension, detectUrl, isAudioFile, PLATFORM_NAMES } from '../shared/url-detect'
import { isHttpUrl } from '../shared/validation'

interface DownloadRow {
  id: number
  url: string
  filename: string
  destination: string
  platform: string
  title: string
  status: string
  total_bytes: number
  received_bytes: number
  error: string
  song_id: number | null
  created_at: number
  completed_at: number | null
}

function rowToItem(r: DownloadRow): DownloadItem {
  return {
    id: r.id,
    url: r.url,
    filename: r.filename,
    destination: r.destination,
    platform: r.platform,
    title: r.title,
    status: r.status as DownloadItem['status'],
    totalBytes: r.total_bytes,
    receivedBytes: r.received_bytes,
    error: r.error,
    songId: r.song_id,
    createdAt: r.created_at,
    completedAt: r.completed_at
  }
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
  return (cleaned || 'download').slice(0, 180)
}

function uniquePath(dir: string, filename: string): string {
  const ext = extname(filename)
  const stem = filename.slice(0, filename.length - ext.length)
  let candidate = join(dir, filename)
  let n = 1
  while (existsSync(candidate)) {
    candidate = join(dir, `${stem} (${n})${ext}`)
    n++
  }
  return candidate
}

export class DownloadManager {
  private controllers = new Map<number, AbortController>()
  private suppressAbort = new Set<number>()
  private shuttingDown = false

  constructor(
    private db: Db,
    private library: LibraryManager,
    private getDownloadDir: () => string,
    private onUpdate: () => void
  ) {
    // Any download that was running when the app closed is now paused and can be resumed.
    this.db.run("UPDATE downloads SET status = 'paused' WHERE status IN ('downloading', 'queued')")
  }

  list(): DownloadItem[] {
    return this.db.all<DownloadRow>('SELECT * FROM downloads ORDER BY created_at DESC').map(rowToItem)
  }

  private get(id: number): DownloadRow | undefined {
    return this.db.get<DownloadRow>('SELECT * FROM downloads WHERE id = ?', [id])
  }

  private emit(): void {
    this.onUpdate()
  }

  async start(opts: DownloadStartOptions): Promise<{ ok: boolean; id?: number; error?: string }> {
    const url = (opts.url || '').trim()
    if (!isHttpUrl(url)) return { ok: false, error: 'Enter a valid http:// or https:// link.' }
    const detection = detectUrl(url)
    if (detection.platform !== 'direct' && detection.platform !== 'unknown') {
      const name = PLATFORM_NAMES[detection.platform] || detection.platform
      return {
        ok: false,
        error: `${name} links are streaming-only and protected. Auralis can import their metadata, but it cannot download audio from ${name}. Use ${name}'s official offline feature instead.`
      }
    }
    let filename = opts.filename ? sanitizeFilename(opts.filename) : ''
    if (!filename) {
      const urlName = decodeURIComponent(basename(new URL(url).pathname)) || 'download'
      filename = sanitizeFilename(isAudioFile(urlName) || audioExtension(url) ? urlName : `${urlName}${audioExtension(url) ? '' : '.mp3'}`)
    }
    if (!isAudioFile(filename)) {
      const ext = audioExtension(url) || 'mp3'
      filename = `${filename}.${ext}`
    }
    const dir = this.getDownloadDir()
    try {
      mkdirSync(dir, { recursive: true })
    } catch (err) {
      return { ok: false, error: `Could not create the download folder: ${(err as Error).message}` }
    }
    const destination = uniquePath(dir, filename)
    const { lastId } = this.db.run(
      `INSERT INTO downloads (url, filename, destination, platform, title, status, created_at) VALUES (?,?,?,?,?, 'queued', ?)`,
      [url, basename(destination), destination, 'direct', opts.title || basename(destination).replace(/\.[a-z0-9]+$/i, ''), Date.now()]
    )
    this.emit()
    void this.run(lastId)
    return { ok: true, id: lastId }
  }

  private async run(id: number): Promise<void> {
    if (this.shuttingDown) return
    const row = this.get(id)
    if (!row) return
    if (row.status === 'completed' || row.status === 'cancelled') return
    const controller = new AbortController()
    this.controllers.set(id, controller)
    this.db.run("UPDATE downloads SET status = 'downloading', error = '' WHERE id = ?", [id])
    this.emit()

    const resumeFrom = row.received_bytes > 0 && existsSync(row.destination) ? row.received_bytes : 0
    const out = createWriteStream(row.destination, { flags: resumeFrom > 0 ? 'a' : 'w' })
    let received = resumeFrom
    let total = row.total_bytes
    let lastEmit = 0
    let failed: Error | null = null
    let needRestart = false

    try {
      const headers: Record<string, string> = { 'User-Agent': `Auralis/${app.getVersion()} (desktop music player)`, Accept: 'audio/*,*/*;q=0.8' }
      if (resumeFrom > 0) headers.Range = `bytes=${resumeFrom}-`
      const res = await fetch(row.url, { headers, signal: controller.signal, redirect: 'follow' })
      if (!res.ok && res.status !== 206) {
        throw new Error(`The server returned HTTP ${res.status} ${res.statusText || ''}`.trim())
      }
      const contentType = (res.headers.get('content-type') || '').toLowerCase()
      if (contentType.includes('text/html') || contentType.includes('application/json')) {
        throw new Error('This link returned a web page instead of audio. Use a direct link to an audio file.')
      }
      if (res.status === 200 && resumeFrom > 0) {
        // Server ignored the Range header: restart from the beginning.
        needRestart = true
        try {
          await res.body?.cancel()
        } catch {}
        return
      }
      const len = Number(res.headers.get('content-length') || 0)
      total = len ? received + len : total
      this.db.run('UPDATE downloads SET total_bytes = ? WHERE id = ?', [total, id])

      if (!res.body) throw new Error('The server sent an empty response.')
      const reader = res.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        received += value.length
        if (!out.write(Buffer.from(value))) {
          await new Promise<void>((resolve) => out.once('drain', () => resolve()))
        }
        const now = Date.now()
        if (now - lastEmit > 150) {
          lastEmit = now
          this.db.run('UPDATE downloads SET received_bytes = ? WHERE id = ?', [received, id])
          this.emit()
        }
      }
      await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())))
    } catch (err) {
      failed = err as Error
      await new Promise<void>((resolve) => out.end(() => resolve()))
    } finally {
      this.controllers.delete(id)
    }

    if (needRestart) {
      this.db.run('UPDATE downloads SET received_bytes = 0 WHERE id = ?', [id])
      void this.run(id)
      return
    }
    const cur = this.get(id)
    if (!cur) return
    if (this.suppressAbort.has(id)) {
      // pause() or cancel() already set the status.
      this.suppressAbort.delete(id)
      return
    }
    if (failed) {
      if (controller.signal.aborted) return
      this.db.run("UPDATE downloads SET status = 'error', error = ?, received_bytes = ? WHERE id = ?", [failed.message, received, id])
      this.emit()
      return
    }
    // Success: verify the file and import it into the library.
    try {
      const size = statSync(cur.destination).size
      if (size === 0) throw new Error('The downloaded file is empty.')
    } catch (err) {
      this.db.run("UPDATE downloads SET status = 'error', error = ? WHERE id = ?", [(err as Error).message, id])
      this.emit()
      return
    }
    this.db.run("UPDATE downloads SET status = 'completed', received_bytes = ?, total_bytes = ?, completed_at = ?, error = '' WHERE id = ?", [
      received,
      total || received,
      Date.now(),
      id
    ])
    this.emit()
    try {
      const imported = await this.library.importFiles([cur.destination], true)
      if (imported.added || imported.updated) {
        const song = this.library.findSongByPath(cur.destination)
        if (song) this.db.run('UPDATE downloads SET song_id = ? WHERE id = ?', [song.id, id])
        this.emit()
      }
    } catch (err) {
      console.warn('[downloads] library import failed', err)
    }
  }

  pause(id: number): void {
    const row = this.get(id)
    if (!row) return
    const controller = this.controllers.get(id)
    if (controller) {
      this.suppressAbort.add(id)
      this.db.run("UPDATE downloads SET status = 'paused' WHERE id = ?", [id])
      controller.abort()
    } else if (row.status === 'queued') {
      this.db.run("UPDATE downloads SET status = 'paused' WHERE id = ?", [id])
    }
    this.emit()
  }

  resume(id: number): void {
    const row = this.get(id)
    if (!row) return
    if (row.status === 'paused' || row.status === 'error') {
      if (row.status === 'error') this.db.run('UPDATE downloads SET received_bytes = 0 WHERE id = ?', [id])
      void this.run(id)
    }
  }

  cancel(id: number): void {
    const row = this.get(id)
    if (!row) return
    const controller = this.controllers.get(id)
    if (controller) {
      this.suppressAbort.add(id)
      controller.abort()
    }
    this.db.run("UPDATE downloads SET status = 'cancelled', error = '' WHERE id = ?", [id])
    try {
      if (existsSync(row.destination)) unlinkSync(row.destination)
    } catch {}
    this.emit()
  }

  remove(id: number): void {
    const row = this.get(id)
    if (!row) return
    if (row.status === 'downloading') this.cancel(id)
    this.db.run('DELETE FROM downloads WHERE id = ?', [id])
    this.emit()
  }

  clearCompleted(): void {
    this.db.run("DELETE FROM downloads WHERE status IN ('completed', 'cancelled')")
    this.emit()
  }

  /**
   * Stops all active downloads during application shutdown. Files stay on disk and rows
   * become 'paused' so they can be resumed on the next launch.
   */
  shutdown(): void {
    this.shuttingDown = true
    for (const [id, controller] of this.controllers) {
      this.suppressAbort.add(id)
      try {
        controller.abort()
      } catch {}
    }
    this.controllers.clear()
    try {
      this.db.run("UPDATE downloads SET status = 'paused' WHERE status IN ('downloading', 'queued')")
    } catch {}
  }
}
