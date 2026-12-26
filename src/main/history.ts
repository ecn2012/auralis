import type { Db } from './db'
import { randomUUID } from 'node:crypto'
import { rowToSong, type SongRow } from './library'
import type { HistoryEntry, ListeningStats } from '../shared/types'

export class HistoryManager {
  constructor(private db: Db) {}

  /**
   * Records one listen. Insert + play_count update happen in one transaction so an
   * interruption can never leave the two out of step. synced marks entries that came from another device.
   */
  record(songId: number, durationPlayed: number, synced = false): void {
    const song = this.db.get<{ id: number }>('SELECT id FROM songs WHERE id = ?', [songId])
    if (!song) return
    const now = Date.now()
    const seconds = Math.max(0, Math.round(Number(durationPlayed) || 0))
    if (seconds <= 0) return
    this.db.transaction(() => {
      this.db.run('INSERT INTO history (song_id, played_at, duration_played, sync_id) VALUES (?,?,?,?)', [songId, now, seconds, randomUUID()])
      if (!synced) this.db.run('UPDATE songs SET play_count = play_count + 1, last_played_at = ? WHERE id = ?', [now, songId])
    })
  }

  /** History entries with their songs, loading all referenced songs in one query. */
  list(limit = 300): HistoryEntry[] {
    const rows = this.db.all<{ id: number; song_id: number; played_at: number; duration_played: number }>(
      'SELECT * FROM history ORDER BY played_at DESC LIMIT ?',
      [limit]
    )
    if (!rows.length) return []
    const songCache = new Map<number, SongRow | undefined>()
    for (const r of rows) songCache.set(r.song_id, undefined)
    const ids = [...songCache.keys()]
    const placeholders = ids.map(() => '?').join(',')
    for (const s of this.db.all<SongRow>(`SELECT * FROM songs WHERE id IN (${placeholders})`, ids)) songCache.set(s.id, s)
    return rows.map((r) => {
      const s = songCache.get(r.song_id)
      return { id: r.id, songId: r.song_id, playedAt: r.played_at, durationPlayed: r.duration_played, song: s ? rowToSong(s) : null }
    })
  }

  clear(): void {
    this.db.transaction(() => {
      this.db.run('DELETE FROM history')
      this.db.run('UPDATE songs SET play_count = 0, last_played_at = NULL')
    })
  }

  stats(): ListeningStats {
    const totals = this.db.get<{ total: number | null; plays: number }>('SELECT SUM(duration_played) AS total, COUNT(*) AS plays FROM history')
    const unique = this.db.get<{ n: number }>('SELECT COUNT(DISTINCT song_id) AS n FROM history')
    const topRows = this.db.all<{ song_id: number; plays: number; seconds: number }>(
      `SELECT song_id, COUNT(*) AS plays, SUM(duration_played) AS seconds FROM history GROUP BY song_id ORDER BY plays DESC, seconds DESC LIMIT 10`
    )
    const songCache = new Map<number, SongRow | undefined>()
    if (topRows.length) {
      const ids = [...new Set(topRows.map((r) => r.song_id))]
      const placeholders = ids.map(() => '?').join(',')
      for (const s of this.db.all<SongRow>(`SELECT * FROM songs WHERE id IN (${placeholders})`, ids)) songCache.set(s.id, s)
    }
    const topSongs = topRows
      .map((r) => {
        const row = songCache.get(r.song_id)
        return row ? { song: rowToSong(row), plays: r.plays, seconds: r.seconds || 0 } : null
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)

    const artistRows = this.db.all<{ artist: string; plays: number; seconds: number }>(
      `SELECT s.artist AS artist, COUNT(*) AS plays, SUM(h.duration_played) AS seconds
       FROM history h JOIN songs s ON s.id = h.song_id GROUP BY s.artist ORDER BY plays DESC LIMIT 8`
    )

    const dailyRows = this.db.all<{ day: string; seconds: number }>(
      `SELECT strftime('%Y-%m-%d', played_at / 1000, 'unixepoch', 'localtime') AS day, SUM(duration_played) AS seconds
       FROM history WHERE played_at >= ? GROUP BY day ORDER BY day ASC`,
      [Date.now() - 29 * 24 * 3600 * 1000]
    )

    return {
      totalSeconds: totals?.total || 0,
      totalPlays: totals?.plays || 0,
      uniqueSongs: unique?.n || 0,
      topSongs,
      topArtists: artistRows,
      daily: dailyRows
    }
  }
}
