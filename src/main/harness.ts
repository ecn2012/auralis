// Automated smoke-test and screenshot harness.
// Activated only when AURALIS_SMOKE and/or AURALIS_CAPTURE are set. It drives the real
// application through its IPC API and the renderer, then writes a report and exits.

import { app, type BrowserWindow } from 'electron'
import { createServer } from 'node:http'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import type { IpcContext } from './ipc'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function js<T = unknown>(win: BrowserWindow, code: string): Promise<T> {
  return (await win.webContents.executeJavaScript(code, true)) as T
}

function makeWav(seconds: number, frequency: number, sampleRate = 44100): Buffer {
  const samples = Math.floor(seconds * sampleRate)
  const dataSize = samples * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate
    const env = Math.min(1, t * 8) * Math.min(1, (seconds - t) * 4)
    const sample = Math.sin(2 * Math.PI * frequency * t) * 0.35 * env
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sample * 32767))), 44 + i * 2)
  }
  return buf
}

export async function runHarness(win: BrowserWindow, ctx: IpcContext): Promise<void> {
  const smokeFile = process.env.AURALIS_SMOKE
  const captureDir = process.env.AURALIS_CAPTURE
  const report: Record<string, unknown> = { startedAt: new Date().toISOString(), checks: [], screenshots: [] }
  const checks = report.checks as Array<{ name: string; ok: boolean; detail?: string }>
  const check = (name: string, ok: boolean, detail = ''): void => {
    checks.push({ name, ok, detail })
    console.log(`[harness] ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  }
  const capture = async (name: string): Promise<void> => {
    if (!captureDir) return
    try {
      await sleep(700)
      const image = await win.webContents.capturePage()
      const file = join(captureDir, `${name}.png`)
      writeFileSync(file, image.toPNG())
      ;(report.screenshots as string[]).push(file)
    } catch (err) {
      console.warn('[harness] capture failed', name, err)
    }
  }

  try {
    if (!win.webContents.isLoading()) await sleep(400)
    await new Promise<void>((resolve) => {
      if (!win.webContents.isLoading()) return resolve()
      win.webContents.once('did-finish-load', () => resolve())
      setTimeout(resolve, 8000)
    })
    // Let the intro animation finish.
    await sleep(4300)

    if (captureDir) {
      mkdirSync(captureDir, { recursive: true })
      await capture('01-home')
    }

    if (smokeFile) {
      const workDir = join(app.getPath('userData'), 'smoke')
      mkdirSync(workDir, { recursive: true })
      const wavA = join(workDir, 'Aurora Drift.wav')
      const wavB = join(workDir, 'Midnight Echoes.wav')
      writeFileSync(wavA, makeWav(8, 220))
      writeFileSync(wavB, makeWav(6, 330))

      // 1. Library import
      const imported = await js<any>(win, `window.auralis.library.importFiles(${JSON.stringify([wavA, wavB])})`)
      check('library.importFiles', imported?.added === 2, JSON.stringify(imported))
      const songs = await js<any[]>(win, `window.auralis.library.list()`)
      check('library.list', songs.length >= 2, `${songs.length} songs`)
      const songA = songs.find((s) => s.path === wavA) || songs[0]
      const songB = songs.find((s) => s.path === wavB) || songs[1]

      // 2. Metadata edit + favourite
      const edited = await js<any>(win, `window.auralis.library.updateSong(${songA.id}, { title: 'Aurora Drift (Edited)', artist: 'Auralis Test', album: 'Signal Garden', genre: 'Ambient', year: 2026, trackNo: 1 })`)
      check('library.updateSong', edited?.title === 'Aurora Drift (Edited)' && edited?.album === 'Signal Garden', JSON.stringify({ title: edited?.title, album: edited?.album }))
      await js(win, `window.auralis.library.setFavorite(${songA.id}, true)`)
      const favs = await js<any[]>(win, `window.auralis.library.list()`)
      check('library.setFavorite', !!favs.find((s) => s.id === songA.id)?.favorite)

      // 3. Playlists
      const pl = await js<any>(win, `window.auralis.playlists.create('Road Trip', ${JSON.stringify([songA.id, songB.id])})`)
      check('playlists.create', pl?.songs?.length === 2, `songs=${pl?.songs?.length}`)
      await js(win, `window.auralis.playlists.reorder(${pl.id}, ${JSON.stringify([songB.id, songA.id])})`)
      const pls = await js<any[]>(win, `window.auralis.playlists.list()`)
      const plAfter = pls.find((p) => p.id === pl.id)
      check('playlists.reorder', plAfter?.songs?.[0]?.id === songB.id, `first=${plAfter?.songs?.[0]?.title}`)
      const dup = await js<any>(win, `window.auralis.playlists.duplicate(${pl.id})`)
      check('playlists.duplicate', !!dup && dup.id !== pl.id && dup.songs.length === 2)
      await js(win, `window.auralis.playlists.rename(${pl.id}, 'Road Trip 2026', 'Test description')`)
      const renamed = (await js<any[]>(win, `window.auralis.playlists.list()`)).find((p) => p.id === pl.id)
      check('playlists.rename', renamed?.name === 'Road Trip 2026')
      await js(win, `window.auralis.playlists.remove(${dup.id})`)
      const afterDelete = await js<any[]>(win, `window.auralis.playlists.list()`)
      check('playlists.remove', !afterDelete.find((p) => p.id === dup.id))

      // 4. Audio playback through the real UI player (refresh the renderer stores first so the player sees the IPC-made changes)
      await js(win, `window.__auralis?.reloadAll()`)
      await sleep(400)
      await js(win, `window.__auralis?.playSong(${songA.id})`)
      await sleep(1800)
      const state1 = await js<any>(win, `window.__auralis?.playerState()`)
      check('player.play (audio advances)', !!state1?.isPlaying && state1.currentTime > 0.6, JSON.stringify({ playing: state1?.isPlaying, t: state1?.currentTime, dur: state1?.duration, error: state1?.error }))
      await js(win, `window.__auralis?.seek(2.5)`)
      await sleep(500)
      const state2 = await js<any>(win, `window.__auralis?.playerState()`)
      check('player.seek', Math.abs((state2?.currentTime ?? 0) - 2.5) < 1.2, `t=${state2?.currentTime}`)
      await js(win, `window.__auralis?.pause()`)
      await sleep(300)
      const state3 = await js<any>(win, `window.__auralis?.playerState()`)
      check('player.pause', state3?.isPlaying === false)
      await js(win, `window.__auralis?.setVolume(0.5)`)
      await sleep(200)
      const state4 = await js<any>(win, `window.__auralis?.playerState()`)
      check('player.volume', Math.abs((state4?.volume ?? 0) - 0.5) < 0.01, `volume=${state4?.volume}`)
      await js(win, `window.__auralis?.playQueue([${songA.id}, ${songB.id}], 0)`)
      await sleep(600)
      await js(win, `window.__auralis?.next()`)
      await sleep(1200)
      const state5 = await js<any>(win, `window.__auralis?.playerState()`)
      check('player.next (queue advances and plays)', state5?.song?.id === songB.id && state5?.isPlaying === true, JSON.stringify({ song: state5?.song?.title, playing: state5?.isPlaying, error: state5?.error }))
      await js(win, `window.__auralis?.pause()`)

      // 5. History + stats
      const stats = await js<any>(win, `window.auralis.history.stats()`)
      check('history.stats', (stats?.totalPlays ?? 0) >= 1, `plays=${stats?.totalPlays} seconds=${Math.round(stats?.totalSeconds ?? 0)}`)
      const history = await js<any[]>(win, `window.auralis.history.list(10)`)
      check('history.list', history.length >= 1, `${history.length} entries`)

      // 6. Lyrics save
      const lyr = await js<any>(win, `window.auralis.lyrics.save(${songA.id}, '[00:00.50] First line\\n[00:01.50] Second line', true)`)
      check('lyrics.save', lyr?.lyricsSynced === true && (lyr?.lyrics || '').includes('Second line'))

      // 7. Settings persistence
      const s1 = await js<any>(win, `window.auralis.settings.update({ eqEnabled: true, eqBands: [4,3,2,1,0,0,0,0,0,0], eqPreset: 'Custom', accent: '#22d3ee' })`)
      const s2 = await js<any>(win, `window.auralis.settings.get()`)
      check('settings.update + get', s2?.eqEnabled === true && s2?.accent === '#22d3ee' && s2?.eqBands?.[0] === 4, JSON.stringify({ accent: s2?.accent, eq: s2?.eqBands }))
      void s1

      // 8. Account registration, login, reset, sessions
      const email = `smoke_${Date.now()}@example.com`
      const reg = await js<any>(win, `window.auralis.auth.register({ username: 'smokeuser', email: ${JSON.stringify(email)}, password: 'SmokeTest123', confirmPassword: 'SmokeTest123', remember: true })`)
      check('auth.register', reg?.ok === true && !!reg?.recoveryCode, reg?.error || `recovery=${reg?.recoveryCode ? 'issued' : 'missing'}`)
      const currentAcc = await js<any>(win, `window.auralis.auth.current()`)
      check('auth.current after register', currentAcc?.email === email)
      const regDup = await js<any>(win, `window.auralis.auth.register({ username: 'smokeuser', email: 'other_' + ${JSON.stringify(email)}, password: 'SmokeTest123', confirmPassword: 'SmokeTest123', remember: false })`)
      check('auth.register rejects duplicate', regDup?.ok === false)
      const wrongLogin = await js<any>(win, `window.auralis.auth.login({ identifier: ${JSON.stringify(email)}, password: 'WrongPass123', remember: true })`)
      check('auth.login rejects wrong password', wrongLogin?.ok === false)
      await js(win, `window.auralis.auth.logout()`)
      const loggedOut = await js<any>(win, `window.auralis.auth.current()`)
      check('auth.logout', loggedOut === null)
      const login = await js<any>(win, `window.auralis.auth.login({ identifier: ${JSON.stringify(email)}, password: 'SmokeTest123', remember: true })`)
      check('auth.login', login?.ok === true && login?.account?.email === email, login?.error || '')
      const prof = await js<any>(win, `window.auralis.auth.updateProfile({ displayName: 'Smoke Tester', bio: 'Automated test account' })`)
      check('auth.updateProfile', prof?.account?.displayName === 'Smoke Tester')
      const badChange = await js<any>(win, `window.auralis.auth.changePassword('WrongPass123', 'NewPass1234', 'NewPass1234')`)
      check('auth.changePassword rejects wrong current', badChange?.ok === false)
      const goodChange = await js<any>(win, `window.auralis.auth.changePassword('SmokeTest123', 'NewPass1234', 'NewPass1234')`)
      check('auth.changePassword', goodChange?.ok === true, goodChange?.error || '')
      const sessions = await js<any[]>(win, `window.auralis.auth.sessions()`)
      check('auth.sessions', sessions.length >= 1 && sessions.some((s) => s.current))
      const reset = await js<any>(win, `window.auralis.auth.resetPassword({ identifier: ${JSON.stringify(email)}, recoveryCode: ${JSON.stringify(reg?.recoveryCode || '')}, newPassword: 'ResetPass123', confirmPassword: 'ResetPass123' })`)
      check('auth.resetPassword (recovery code)', reset?.ok === true, reset?.error || '')
      const loginReset = await js<any>(win, `window.auralis.auth.login({ identifier: ${JSON.stringify(email)}, password: 'ResetPass123', remember: true })`)
      check('auth.login with reset password', loginReset?.ok === true)
      const lookup = await js<any>(win, `window.auralis.platforms.resolveUrl('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT')`)
      check('platforms.resolveUrl detects Spotify public link', lookup?.platform === 'spotify' && lookup?.type === 'track', JSON.stringify({ title: lookup?.title, importable: lookup?.importable, notes: String(lookup?.notes || '').slice(0, 80) }))

      // 9. Direct download from a local server, plus rejection of a protected platform link
      const server = createServer((req, res) => {
        if (req.url === '/tone.wav') {
          const buf = makeWav(2, 440)
          const range = req.headers.range
          if (range) {
            const m = /bytes=(\d+)-(\d*)/.exec(range)
            const start = Number(m?.[1] || 0)
            const end = m?.[2] ? Number(m[2]) : buf.length - 1
            res.writeHead(206, { 'Content-Type': 'audio/wav', 'Content-Range': `bytes ${start}-${end}/${buf.length}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' })
            res.end(buf.subarray(start, end + 1))
          } else {
            res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': buf.length, 'Accept-Ranges': 'bytes' })
            res.end(buf)
          }
        } else {
          res.writeHead(404).end('not found')
        }
      })
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
      const port = (server.address() as { port: number }).port
      const rejectDl = await js<any>(win, `window.auralis.downloads.start({ url: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT' })`)
      check('downloads.start rejects protected streaming link', rejectDl?.ok === false, String(rejectDl?.error || '').slice(0, 70))
      await js(win, `window.auralis.settings.update({ downloadDir: ${JSON.stringify(join(workDir, 'downloads'))} })`)
      const dl = await js<any>(win, `window.auralis.downloads.start({ url: 'http://127.0.0.1:${port}/tone.wav', filename: 'Downloaded Tone.wav' })`)
      interface DlRow {
        id: number
        status: string
        receivedBytes: number
        error?: string
        destination?: string
      }
      const dlId = Number(dl?.id)
      let dlItem: DlRow | undefined
      for (let i = 0; i < 40; i++) {
        await sleep(250)
        const items = await js<DlRow[]>(win, `window.auralis.downloads.list()`)
        dlItem = items.find((d) => d.id === dlId)
        if (dlItem && ['completed', 'error', 'cancelled'].includes(dlItem.status)) break
      }
      check('downloads.start completes', dlItem?.status === 'completed' && dlItem?.receivedBytes > 1000, JSON.stringify({ status: dlItem?.status, bytes: dlItem?.receivedBytes, error: dlItem?.error }))
      const songsAfterDl = await js<any[]>(win, `window.auralis.library.list()`)
      check('downloads auto-import to library', !!dlItem && songsAfterDl.some((s) => s.path === dlItem.destination), `songs=${songsAfterDl.length}`)
      server.close()

      // 10. Cloud sync against the local sync server (only when AURALIS_SMOKE_SERVER is set)
      const syncUrl = process.env.AURALIS_SMOKE_SYNC_URL
      if (syncUrl) {
        await js(win, `window.auralis.sync.updateServerUrl(${JSON.stringify(syncUrl)})`)
        await js(win, `window.auralis.settings.update({ syncServerUrl: ${JSON.stringify(syncUrl)} })`)
        const syncRes = await js<any>(win, `window.auralis.sync.enable('ResetPass123')`)
        check('sync.enable + first sync', syncRes?.enabled === true && ['synced', 'idle'].includes(syncRes?.state), JSON.stringify({ state: syncRes?.state, message: syncRes?.message }))
        const after = await js<any[]>(win, `window.auralis.playlists.list()`)
        check('sync preserves playlists', after.some((p) => p.name === 'Road Trip 2026'), `playlists=${after.length}`)
        const runAgain = await js<any>(win, `window.auralis.sync.run()`)
        check('sync.run', runAgain?.state === 'synced', JSON.stringify({ state: runAgain?.state, message: runAgain?.message }))
      }

      // 11. Persistence: DB file exists and has data
      check('database file exists', existsSync(join(app.getPath('userData'), 'auralis.db')))
      report.durationMs = Date.now() - new Date(report.startedAt as string).getTime()
    }

    if (captureDir) {
      // Fresh app instance for screenshots: seed a small demo library so every page has content.
      const { settings } = ctx
      const demoIds = (await ctx.library.listSongs()).map((s) => s.id)
      if (!demoIds.length) {
        const workDir = join(app.getPath('userData'), 'demo')
        mkdirSync(workDir, { recursive: true })
        const files: string[] = []
        const demos: Array<[string, number]> = [
          ['Neon Skyline.wav', 261],
          ['Velvet Orbit.wav', 294],
          ['Afterglow.wav', 329],
          ['Paper Planets.wav', 349],
          ['Violet Hour.wav', 392],
          ['Glass Horizon.wav', 440]
        ]
        for (const [name, f] of demos) {
          const p = join(workDir, name)
          writeFileSync(p, makeWav(8, f))
          files.push(p)
        }
        await js(win, `window.auralis.library.importFiles(${JSON.stringify(files)})`)
      }
      const demoSongs = await js<any[]>(win, `window.auralis.library.list()`)
      const names = ['Neon Skyline', 'Velvet Orbit', 'Afterglow', 'Paper Planets', 'Violet Hour', 'Glass Horizon']
      const artists = ['Nova Lane', 'Kairo', 'Lumen Field', 'Nova Lane', 'Kairo', 'Lumen Field']
      const albums = ['Midnight Bloom', 'Soft Machines', 'Colour Theory', 'Paper Planets', 'Soft Machines', 'Colour Theory']
      for (let i = 0; i < demoSongs.length; i++) {
        const s = demoSongs[i]
        if (s.source !== 'local') continue
        const idx = i % names.length
        await js(win, `window.auralis.library.updateSong(${s.id}, { title: ${JSON.stringify(names[idx])}, artist: ${JSON.stringify(artists[idx])}, album: ${JSON.stringify(albums[idx])}, genre: 'Electronic', year: 2026, trackNo: ${(idx % 3) + 1}, lyrics: '[00:00.50] Lights above the city\\n[00:01.00] We are moving through the sound' , lyricsSynced: true })`)
        if (i % 2 === 0) await js(win, `window.auralis.library.setFavorite(${s.id}, true)`)
      }
      const all = await js<any[]>(win, `window.auralis.library.list()`)
      const localSongs = all.filter((s) => s.source === 'local')
      // Clear smoke history noise and seed a clean history.
      await js(win, `window.auralis.history.clear()`)
      for (const s of localSongs.slice(0, 4)) await js(win, `window.auralis.history.record(${s.id}, ${Math.round(30 + (s.id % 4) * 24)})`)
      const existingPls = await js<any[]>(win, `window.auralis.playlists.list()`)
      if (!existingPls.some((p) => p.name === 'Night Drive')) {
        await js(win, `window.auralis.playlists.create('Night Drive', ${JSON.stringify(localSongs.slice(0, 4).map((s) => s.id))})`)
        await js(win, `window.auralis.playlists.create('Focus Flow', ${JSON.stringify(localSongs.slice(2, 6).map((s) => s.id))})`)
      }
      settings.update({ accent: '#8b5cf6', theme: 'midnight' })
      await js(win, `window.__auralis?.reloadAll?.()`)
      await sleep(900)

      const pages: Array<[string, string]> = [
        ['home', '02-home'],
        ['library', '03-library'],
        ['local', '04-local-music'],
        ['online', '05-online-music'],
        ['import', '06-import-music'],
        ['platforms', '07-connected-platforms'],
        ['downloads', '08-downloads'],
        ['playlists', '09-playlists'],
        ['favorites', '10-favourites'],
        ['history', '11-listening-history'],
        ['discover', '12-discover'],
        ['profile', '13-profile'],
        ['settings', '14-settings']
      ]
      for (const [route, file] of pages) {
        await js(win, `window.__auralis?.go(${JSON.stringify(route)})`)
        await sleep(900)
        await capture(file)
      }
      // Settings → About: update checker card after a real check.
      await js(win, `window.__auralis?.go('settings')`)
      await sleep(500)
      await js(win, `(() => { const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes('About Auralis')); if (b) b.click(); return !!b })()`)
      await sleep(500)
      await js(win, `window.auralis.updates.check()`)
      await sleep(1000)
      await capture('17-settings-about')
      // Now playing view
      await js(win, `window.__auralis?.playSong(${localSongs[0]?.id})`)
      await sleep(900)
      await js(win, `window.__auralis?.openNowPlaying?.()`)
      await sleep(1400)
      await capture('15-now-playing')
      await js(win, `window.__auralis?.closeOverlays?.()`)
      await js(win, `window.__auralis?.go('playlist')`)
      await sleep(300)
      const plId = (await js<any[]>(win, `window.auralis.playlists.list()`))[0]?.id
      if (plId) {
        await js(win, `window.__auralis?.go('playlist/${plId}')`)
        await sleep(900)
        await capture('16-playlist-detail')
      }
    }
  } catch (err) {
    report.error = (err as Error).stack || String(err)
    console.error('[harness] error', err)
  }

  if (smokeFile && smokeFile !== '1') {
    report.finishedAt = new Date().toISOString()
    report.passed = checks.filter((c) => c.ok).length
    report.failed = checks.filter((c) => !c.ok).length
    try {
      writeFileSync(smokeFile, JSON.stringify(report, null, 2))
    } catch (err) {
      console.error('[harness] could not write report', err)
    }
    console.log(`[harness] SUMMARY passed=${report.passed} failed=${report.failed}`)
    setTimeout(() => {
      app.quit()
    }, 500)
  } else {
    console.log('[harness] capture complete', JSON.stringify(report.screenshots))
    if (captureDir) setTimeout(() => app.quit(), 600)
  }
}
