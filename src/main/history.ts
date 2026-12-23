import type { Db } from './db'
import { randomUUID } from 'node:crypto'
import { rowToSong, type SongRow } from './library'
import type { HistoryEntry, ListeningStats } from '../shared/types'

export class HistoryManager {
  constructor(private db: Db) {}

  record(songId: number, durationPlayed: number): void {
    const song = this.db.get<{ id: number }>('SELECT id FROM songs WHERE id = ?', [songId])
    if (!song) return
    const now = Date.now()
    const seconds = Math.max(0, Math.round(Number(durationPlayed) || 0))
    if (seconds <= 0) return
    this.db.run('INSERT INTO history (song_id, played_at, duration_played, sync_id) VALUES (?,?,?,?)', [songId, now, seconds, randomUUID()])
    this.db.run('UPDATE songs SET play_count = play_count + 1, last_played_at = ? WHERE id = ?', [now, songId])
  }

  list(limit = 300): HistoryEntry[] {
    const rows = this.db.all<{ id: number; song_id: number; played_at: number; duration_played: number }>(
      'SELECT * FROM history ORDER BY played_at DESC LIMIT ?',
      [limit]
    )
    const songCache = new Map<number, SongRow | undefined>()
    return rows.map((r) => {
      if (!songCache.has(r.song_id)) {
        songCache.set(r.song_id, this.db.get<SongRow>('SELECT * FROM songs WHERE id = ?', [r.song_id]))
      }
      const s = songCache.get(r.song_id)
      return { id: r.id, songId: r.song_id, playedAt: r.played_at, durationPlayed: r.duration_played, song: s ? rowToSong(s) : null }
    })
  }

  clear(): void {
    this.db.run('DELETE FROM history')
    this.db.run('UPDATE songs SET play_count = 0, last_played_at = NULL')
  }

  stats(): ListeningStats {
    const totals = this.db.get<{ total: number | null; plays: number }>('SELECT SUM(duration_played) AS total, COUNT(*) AS plays FROM history')
    const unique = this.db.get<{ n: number }>('SELECT COUNT(DISTINCT song_id) AS n FROM history')
    const topRows = this.db.all<{ song_id: number; plays: number; seconds: number }>(
      `SELECT song_id, COUNT(*) AS plays, SUM(duration_played) AS seconds FROM history GROUP BY song_id ORDER BY plays DESC, seconds DESC LIMIT 10`
    )
    const topSongs = topRows
      .map((r) => {
        const row = this.db.get<SongRow>('SELECT * FROM songs WHERE id = ?', [r.song_id])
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
