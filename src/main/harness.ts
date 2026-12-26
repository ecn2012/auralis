// Automated smoke-test and screenshot harness.
// Activated only when AURALIS_SMOKE and/or AURALIS_CAPTURE are set. It drives the real
// application through its IPC API and the renderer, then writes a report and exits.

import { app, type BrowserWindow } from 'electron'
import { createServer } from 'node:http'
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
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

      // 3b. Phase 3: playlist folders, bulk remove, ordering, duplicates, metadata checks
      const folder = await js<any>(win, `window.auralis.playlists.createFolder('Smoke Folder')`)
      check('playlists.createFolder', !!folder?.id && folder?.name === 'Smoke Folder')
      await js(win, `window.auralis.playlists.moveToFolder(${pl.id}, ${folder.id})`)
      const moved = (await js<any[]>(win, `window.auralis.playlists.list()`)).find((p) => p.id === pl.id)
      check('playlists.moveToFolder', moved?.folderId === folder.id)
      const removedCount = await js<number>(win, `window.auralis.playlists.removeSongs(${pl.id}, ${JSON.stringify([songA.id])})`)
      const afterBulk = (await js<any[]>(win, `window.auralis.playlists.list()`)).find((p) => p.id === pl.id)
      check('playlists.removeSongs', removedCount === 1 && afterBulk?.songs?.length === 1, `removed=${removedCount}`)
      await js(win, `window.auralis.playlists.renameFolder(${folder.id}, 'Smoke Folder 2')`)
      const folders = await js<any[]>(win, `window.auralis.playlists.folders()`)
      check('playlists.renameFolder', folders.some((f) => f.id === folder.id && f.name === 'Smoke Folder 2'))
      await js(win, `window.auralis.playlists.deleteFolder(${folder.id})`)
      const foldersAfter = await js<any[]>(win, `window.auralis.playlists.folders()`)
      const plAfterFolderDelete = (await js<any[]>(win, `window.auralis.playlists.list()`)).find((p) => p.id === pl.id)
      check('playlists.deleteFolder', !foldersAfter.some((f) => f.id === folder.id) && plAfterFolderDelete?.folderId === null)
      const dupGroups = await js<any[]>(win, `window.auralis.library.findDuplicates()`)
      check('library.findDuplicates', Array.isArray(dupGroups), `${dupGroups?.length} groups`)
      const missing = await js<any[]>(win, `window.auralis.library.findMissingMetadata()`)
      check('library.findMissingMetadata', Array.isArray(missing), `${missing?.length} rows`)
      const historyRec = await js(win, `window.auralis.history.record(${songA.id}, 6)`)
      void historyRec
      const counted = (await js<any[]>(win, `window.auralis.library.list()`)).find((s) => s.id === songA.id)
      check('library.playCount', (counted?.playCount ?? 0) >= 1, `count=${counted?.playCount}`)

      // 4. Audio playback through the real UI player (refresh the renderer stores first so the player sees the IPC-made changes)
      await js(win, `window.__auralis?.reloadAll()`)
      await sleep(400)
      await js(win, `window.__auralis?.playSong(${songA.id})`)
      // Poll instead of a fixed delay: audio start can be slower on a cold packaged launch.
      let state1: any = null
      for (let i = 0; i < 30; i++) {
        await sleep(150)
        state1 = await js<any>(win, `window.__auralis?.playerState()`)
        if (state1?.isPlaying && (state1.currentTime ?? 0) > 0.6) break
      }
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

      // 5b. Phase 2: crossfade, queue, shuffle and repeat through the real player
      // A short track pair for crossfade: 5 s + 4 s so a 2 s fade starts at 3 s.
      const wavC = join(workDir, 'Short Fade One.wav')
      const wavD = join(workDir, 'Short Fade Two.wav')
      writeFileSync(wavC, makeWav(5, 440))
      writeFileSync(wavD, makeWav(4, 550))
      const imp2 = await js<any>(win, `window.auralis.library.importFiles(${JSON.stringify([wavC, wavD])})`)
      await js(win, `window.__auralis?.reloadAll()`)
      const all2 = await js<any[]>(win, `window.auralis.library.list()`)
      const songC = all2.find((s) => s.path === wavC)
      const songD = all2.find((s) => s.path === wavD)
      check('phase2.import short tracks', imp2?.added === 2 && !!songC && !!songD, JSON.stringify(imp2))
      // Crossfade settings: default off, invalid value rejected, valid stored.
      const cfDefault = await js<any>(win, `window.auralis.settings.get()`)
      const cfSet = await js<any>(win, `window.auralis.settings.update({ crossfade: 2 })`)
      const cfBad = await js<any>(win, `window.auralis.settings.update({ crossfade: 7 })`)
      check('phase2.crossfade settings persist and validate', cfDefault?.crossfade === 0 && cfSet?.crossfade === 2 && cfBad?.crossfade === 2, JSON.stringify({ before: cfDefault?.crossfade, set: cfSet?.crossfade, bad: cfBad?.crossfade }))

      // Crossfade from C to D (queue = [C, D], no repeat). The fade should start near 3 s of C.
      await js(win, `window.__auralis?.playQueue([${songC.id}, ${songD.id}], 0)`)
      const cfDeadline = Date.now() + 9000
      let sawCrossfade = false
      let cfState: any = null
      let switchedAt = 0
      while (Date.now() < cfDeadline) {
        cfState = await js<any>(win, `window.__auralis?.playerState()`)
        if (cfState?.crossfading) sawCrossfade = true
        if (cfState?.song?.id === songD.id && cfState?.isPlaying) {
          switchedAt = Date.now()
          break
        }
        await sleep(80)
      }
      await sleep(1200)
      const cfAfter = await js<any>(win, `window.__auralis?.playerState()`)
      check('phase2.crossfade runs and hands over to the next track', sawCrossfade && cfAfter?.song?.id === songD.id && cfAfter?.isPlaying && cfAfter?.crossfading === false && cfAfter?.currentTime > 0.4, JSON.stringify({ sawCrossfade, song: cfAfter?.song?.title, playing: cfAfter?.isPlaying, cf: cfAfter?.crossfading, t: cfAfter?.currentTime, error: cfAfter?.error, switchedAt }))

      // Rapid next/previous: the final track plays, only one crossfade state, no error.
      await js(win, `window.__auralis?.playQueue([${songC.id}, ${songD.id}, ${songA.id}, ${songB.id}], 0)`)
      await sleep(250)
      for (let i = 0; i < 6; i++) {
        await js(win, `window.__auralis?.next()`)
        await sleep(60)
      }
      await js(win, `window.__auralis?.prev()`)
      await sleep(1500)
      const rapid = await js<any>(win, `window.__auralis?.playerState()`)
      check('phase2.rapid skipping stays clean', rapid?.isPlaying === true && rapid?.error == null && rapid?.crossfading === false, JSON.stringify({ song: rapid?.song?.title, playing: rapid?.isPlaying, cf: rapid?.crossfading, error: rapid?.error }))

      // Failed audio load: import a file, delete it from disk, then play it ahead of a good track.
      // The missing file must fail cleanly and the player must skip to the good track.
      const wavGone = join(workDir, 'Gone.wav')
      writeFileSync(wavGone, makeWav(3, 500))
      await js(win, `window.auralis.library.importFiles(${JSON.stringify([wavGone])})`)
      await js(win, `window.__auralis?.reloadAll()`)
      const withGone = await js<any[]>(win, `window.auralis.library.list()`)
      const songGone = withGone.find((s) => s.path === wavGone)
      rmSync(wavGone, { force: true })
      await js(win, `window.__auralis?.playQueue([${songGone.id}, ${songC.id}], 0)`)
      await sleep(2500)
      const afterErr = await js<any>(win, `window.__auralis?.playerState()`)
      check('phase2.missing file fails cleanly and skips to the next track', afterErr?.song?.id === songC.id && afterErr?.isPlaying === true, JSON.stringify({ song: afterErr?.song?.title, playing: afterErr?.isPlaying, error: afterErr?.error }))
      await js(win, `window.__auralis?.pause()`)
      await js(win, `window.__auralis?.playQueue([${songGone.id}], 0)`)
      await sleep(1500)
      const onlyBad = await js<any>(win, `window.__auralis?.playerState()`)
      check('phase2.missing file alone stops with a message', onlyBad?.isPlaying === false && typeof onlyBad?.error === 'string' && onlyBad.error.length > 0, JSON.stringify({ playing: onlyBad?.isPlaying, error: onlyBad?.error }))
      await js(win, `window.__auralis?.pause()`)
      // The missing song is left in the library (it is not deleted by a failed play).
      const listAfterGone = await js<any[]>(win, `window.auralis.library.list()`)
      const goneAfter = listAfterGone.find((s) => s.id === songGone.id)
      check('phase2.missing song stays in the library after a failed play', !!goneAfter, `missing=${goneAfter?.missing}`)

      // Queue management: play next, remove, reorder, clear, save as playlist, restore.
      await js(win, `window.__auralis?.playQueue([${songA.id}, ${songB.id}], 0)`)
      await sleep(200)
      await js(win, `window.__auralis?.addToQueue(${songC.id}, false)`)
      await js(win, `window.__auralis?.addToQueue(${songD.id}, true)`)
      const q1 = await js<any>(win, `window.__auralis?.playerState()`)
      const qids1 = (q1?.queue || []).map((s: any) => s.id)
      check('phase2.play next and add to queue', qids1.length === 4 && qids1[1] === songD.id && qids1[3] === songC.id, JSON.stringify(qids1))
      await js(win, `window.__auralis?.reorderQueue(1, 3)`)
      const q2 = await js<any>(win, `window.__auralis?.playerState()`)
      check('phase2.reorder queue keeps current track', (q2?.queue || []).map((s: any) => s.id).join(',') === [songA.id, songB.id, songC.id, songD.id].join(',') && q2?.song?.id === songA.id, JSON.stringify((q2?.queue || []).map((s: any) => s.id)))
      // After the reorder the queue is [A, B, C, D] at indexes 0..3. Remove index 2 (C).
      await js(win, `window.__auralis?.removeFromQueue(2)`)
      const q3 = await js<any>(win, `window.__auralis?.playerState()`)
      check('phase2.remove from queue', (q3?.queue || []).length === 3 && (q3?.queue || []).map((s: any) => s.id).join(',') === [songA.id, songB.id, songD.id].join(','), JSON.stringify((q3?.queue || []).map((s: any) => s.id)))
      await js(win, `window.__auralis?.saveQueueAsPlaylist('Smoke Queue')`)
      const saved = await js<any[]>(win, `window.auralis.playlists.list()`)
      const savedPl = saved.find((p) => p.name === 'Smoke Queue')
      const savedOrder = (savedPl?.songs || []).map((s: any) => s.id)
      check('phase2.save queue as playlist', !!savedPl && savedOrder.length === 3 && savedOrder.join(',') === [songA.id, songB.id, songD.id].join(','), JSON.stringify(savedOrder))
      const savedSettings = await js<any>(win, `window.auralis.settings.get()`)
      check('phase2.saved queue is remembered in settings', (savedSettings?.recentQueues || []).some((q: any) => q.playlistId === savedPl?.id), JSON.stringify(savedSettings?.recentQueues))
      await js(win, `window.__auralis?.clearQueue()`)
      const q4 = await js<any>(win, `window.__auralis?.playerState()`)
      check('phase2.clear queue keeps the current track', (q4?.queue || []).length === 1 && q4?.queue?.[0]?.id === songA.id, JSON.stringify((q4?.queue || []).map((s: any) => s.id)))
      await js(win, `window.__auralis?.restoreRecentQueue(0)`)
      await sleep(400)
      const q5 = await js<any>(win, `window.__auralis?.playerState()`)
      const restoredIds = (q5?.queue || []).map((s: any) => s.id)
      check('phase2.restore recent queue in saved order', restoredIds.join(',') === savedOrder.join(','), JSON.stringify(restoredIds))

      // Shuffle and repeat: shuffle keeps all tracks and does not repeat the previous track right away; repeat all wraps.
      const beforeShuffle = (q5?.queue || []).map((s: any) => s.id)
      await js(win, `window.__auralis?.toggleShuffle()`)
      const sh = await js<any>(win, `window.__auralis?.playerState()`)
      const shIds = (sh?.queue || []).map((s: any) => s.id)
      check('phase2.shuffle keeps every track and stays on the current one', sh?.shuffle === true && shIds.length === beforeShuffle.length && [...shIds].sort().join(',') === [...beforeShuffle].sort().join(',') && shIds[0] === sh?.song?.id, JSON.stringify(shIds))
      await js(win, `window.__auralis?.toggleShuffle()`)
      const unsh = await js<any>(win, `window.__auralis?.playerState()`)
      check('phase2.unshuffle restores order at the current track', unsh?.shuffle === false && (unsh?.queue || []).map((s: any) => s.id).join(',') === beforeShuffle.join(',') && unsh?.song?.id === beforeShuffle[0], JSON.stringify((unsh?.queue || []).map((s: any) => s.id)))
      await js(win, `window.__auralis?.cycleRepeat()`)
      const repAll = await js<any>(win, `window.__auralis?.playerState()`)
      await js(win, `window.__auralis?.cycleRepeat()`)
      const repOne = await js<any>(win, `window.__auralis?.playerState()`)
      await js(win, `window.__auralis?.cycleRepeat()`)
      const repOff = await js<any>(win, `window.__auralis?.playerState()`)
      check('phase2.repeat cycles off → all → one → off', repAll?.repeat === 'all' && repOne?.repeat === 'one' && repOff?.repeat === 'off', JSON.stringify({ all: repAll?.repeat, one: repOne?.repeat, off: repOff?.repeat }))
      // Repeat all from the last track wraps to the first.
      await js(win, `window.__auralis?.cycleRepeat()`)
      const qLast = await js<any>(win, `window.__auralis?.playerState()`)
      await js(win, `window.__auralis?.jumpTo(${(qLast?.queue || []).length - 1})`)
      await sleep(300)
      await js(win, `window.__auralis?.next()`)
      await sleep(500)
      const wrapped = await js<any>(win, `window.__auralis?.playerState()`)
      check('phase2.repeat all wraps to the first track', wrapped?.song?.id === beforeShuffle[0], JSON.stringify({ song: wrapped?.song?.title }))
      await js(win, `window.__auralis?.pause()`)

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
      // The row is marked completed just before the library import runs, so wait for the imported song to appear.
      let songsAfterDl: any[] = []
      let autoImported = false
      for (let i = 0; i < 30; i++) {
        songsAfterDl = await js<any[]>(win, `window.auralis.library.list()`)
        if (!!dlItem && songsAfterDl.some((s) => s.path === dlItem!.destination)) {
          autoImported = true
          break
        }
        await sleep(200)
      }
      check('downloads auto-import to library', autoImported, `songs=${songsAfterDl.length}`)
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

      // 12. Phase 4: player controls, audio output, visualiser, shortcuts and lyrics timing
      const p4Default = await js<any>(win, "window.auralis.settings.get()")
      check(
        'phase4.new settings have safe defaults',
        p4Default?.showRemainingTime === false && p4Default?.audioOutput === 'default' && p4Default?.muted === false && typeof p4Default?.shortcuts === 'object',
        JSON.stringify({ remaining: p4Default?.showRemainingTime, output: p4Default?.audioOutput, muted: p4Default?.muted })
      )
      const p4Visual = await js<any>(win, "window.auralis.settings.update({ visualizerStyle: 'particles', showVisualizer: true, showRemainingTime: true })")
      const p4VisualBad = await js<any>(win, "window.auralis.settings.update({ visualizerStyle: 'spiral' })")
      check(
        'phase4.visualiser style and remaining time persist and validate',
        p4Visual?.visualizerStyle === 'particles' && p4VisualBad?.visualizerStyle === 'particles' && p4Visual?.showRemainingTime === true && p4Visual?.showVisualizer === true,
        JSON.stringify({ style: p4VisualBad?.visualizerStyle, remaining: p4Visual?.showRemainingTime })
      )
      const p4Short = await js<any>(win, "window.auralis.settings.update({ shortcuts: { toggle: 'Ctrl+Alt+Space', next: 'Ctrl+Alt+Right', mute: 'not-a-combo', prev: 'Ctrl+Alt+Space' } })")
      check(
        'phase4.shortcuts save, sanitize invalid keys and resolve duplicates',
        p4Short?.shortcuts?.toggle === 'Ctrl+Alt+Space' && p4Short?.shortcuts?.next === 'Ctrl+Alt+Right' && p4Short?.shortcuts?.mute === 'M' && p4Short?.shortcuts?.prev === 'Ctrl+Left' && p4Short?.shortcuts?.search === 'Ctrl+K',
        JSON.stringify({ toggle: p4Short?.shortcuts?.toggle, next: p4Short?.shortcuts?.next, mute: p4Short?.shortcuts?.mute, prev: p4Short?.shortcuts?.prev })
      )
      // Reset the overrides above, then check the real key handler in the renderer.
      await js(win, "window.auralis.settings.update({ shortcuts: {} })")
      await js(win, "window.__auralis?.reloadAll()")
      await sleep(300)
      const p4MuteBefore = await js<any>(win, "window.__auralis?.playerState().muted")
      await js(win, "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))")
      await sleep(350)
      const p4MuteAfter = await js<any>(win, "window.__auralis?.playerState().muted")
      const p4SavedMute = await js<any>(win, "window.auralis.settings.get()")
      check(
        'phase4.mute shortcut works and mute is saved with the volume',
        p4MuteAfter === !p4MuteBefore && p4SavedMute?.muted === p4MuteAfter,
        JSON.stringify({ before: p4MuteBefore, after: p4MuteAfter, saved: p4SavedMute?.muted })
      )
      const p4Typing = await js<boolean>(
        win,
        "(() => { const input = document.createElement('input'); input.type = 'text'; document.body.appendChild(input); input.focus(); const before = window.__auralis?.playerState().muted; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true })); const after = window.__auralis?.playerState().muted; input.remove(); return before === after })()"
      )
      check('phase4.shortcuts do not fire inside text inputs', p4Typing === true)
      await js(win, "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))")
      await sleep(250)
      const p4Out = await js<any>(win, "window.__auralis?.setOutputDevice('missing-device-for-smoke')")
      const p4OutState = await js<any>(win, "window.__auralis?.playerState()")
      check(
        'phase4.unavailable output device is rejected gracefully',
        p4Out === false && p4OutState?.outputDevice === 'default',
        JSON.stringify({ accepted: p4Out, output: p4OutState?.outputDevice })
      )
      const p4LyricsSaved = await js<any>(win, "window.auralis.lyrics.save(" + songA.id + ", 'First line\\nSecond line\\nThird line', false)")
      const p4Retimed = await js<any>(win, "window.__auralis?.retimeLyric(" + songA.id + ", 1, 4.25)")
      const p4LyricsReload = await js<any[]>(win, "window.auralis.library.list()")
      const p4Stored = p4LyricsReload.find((x: any) => x.id === songA.id)
      check(
        'phase4.lyrics retime saves a timestamp for one line and keeps the others',
        !!p4LyricsSaved && (p4Retimed?.lyrics || '').includes('[00:04.25] Second line') && (p4Retimed?.lyrics || '').includes('First line') && (p4Retimed?.lyrics || '').includes('Third line') && p4Retimed?.lyricsSynced === true && (p4Stored?.lyrics || '').includes('Second line'),
        String(p4Retimed?.lyrics || '').replace(/\n/g, ' | ')
      )
      const p4Reload = await js<any>(win, "window.__auralis?.reloadAll().then(() => window.auralis.settings.get())")
      check(
        'phase4.new settings survive reload',
        p4Reload?.visualizerStyle === 'particles' && p4Reload?.showRemainingTime === true,
        JSON.stringify({ style: p4Reload?.visualizerStyle, remaining: p4Reload?.showRemainingTime })
      )
      await js(win, "window.auralis.settings.update({ showRemainingTime: false, visualizerStyle: 'bars' })")

      // 13. Phase 5: backup, validation, merge/replace restore, recovery and deletion
      const p5Defaults = await js<any>(win, 'window.auralis.settings.get()')
      check(
        'phase5.backup settings default to library data only with a backup folder',
        p5Defaults?.backupIncludeMusic === false && typeof p5Defaults?.backupDir === 'string' && p5Defaults.backupDir.length > 0,
        JSON.stringify({ includeMusic: p5Defaults?.backupIncludeMusic, dir: p5Defaults?.backupDir })
      )
      const p5BackupDir = join(workDir, 'backups')
      const p5WavPost = join(workDir, 'Post Backup.wav')
      writeFileSync(p5WavPost, makeWav(2, 660))
      await js(win, `window.auralis.settings.update({ backupDir: ${JSON.stringify(p5BackupDir)}, theme: 'ocean' })`)
      const p5Created = await js<any>(win, 'window.auralis.backup.create({ includeMusic: false })')
      const p5File = p5Created?.path
      const p5Cats: string[] = p5Created?.summary?.manifest?.categories || []
      check(
        'phase5.create backup writes a valid versioned manifest',
        p5Created?.ok === true && typeof p5File === 'string' && existsSync(p5File) && p5Created?.summary?.valid === true && p5Created?.summary?.manifest?.formatVersion === 1 && p5Created?.summary?.includesMusicFiles === false && p5Cats.includes('settings') && p5Cats.includes('playlists') && p5Cats.includes('history') && p5Cats.includes('lyrics') && p5Cats.includes('artwork'),
        JSON.stringify({ counts: p5Created?.summary?.manifest?.counts })
      )
      const p5List = p5File ? await js<any[]>(win, 'window.auralis.backup.list()') : []
      check(
        'phase5.backup list validates the backup and shows details',
        p5List.length === 1 && p5List[0].valid === true && p5List[0].manifest?.appVersion === app.getVersion() && p5List[0].createdAt > 0 && p5List[0].sizeBytes > 100,
        JSON.stringify({ count: p5List.length, valid: p5List[0]?.valid })
      )
      await js(win, `window.auralis.library.importFiles(${JSON.stringify([p5WavPost])})`)
      const p5FavTarget = (await js<any[]>(win, 'window.auralis.library.list()')).find((s) => s.path === wavA)
      if (p5FavTarget) await js(win, `window.auralis.library.setFavorite(${p5FavTarget.id}, false)`)
      const p5BeforePls = await js<any[]>(win, 'window.auralis.playlists.list()')
      const p5QueuePl = p5BeforePls.find((p) => p.name === 'Smoke Queue')
      if (p5QueuePl) await js(win, `window.auralis.playlists.remove(${p5QueuePl.id})`)
      await js(win, "window.auralis.playlists.create('After Backup', [])")
      const p5PrevMerge = p5File ? await js<any>(win, `window.auralis.backup.preview(${JSON.stringify(p5File)}, 'merge')`) : null
      check(
        'phase5.merge preview reports changes before confirmation',
        p5PrevMerge?.ok === true && p5PrevMerge?.counts?.favouritesAdded >= 1 && (!p5QueuePl || p5PrevMerge?.counts?.playlistsAdded >= 1) && p5PrevMerge?.counts?.settingsReplaced === false,
        JSON.stringify(p5PrevMerge?.counts)
      )
      const p5Merge = p5File ? await js<any>(win, `window.auralis.backup.restore(${JSON.stringify(p5File)}, 'merge')`) : null
      await sleep(400)
      const p5AfterMergeSongs = await js<any[]>(win, 'window.auralis.library.list()')
      const p5AfterMergePls = await js<any[]>(win, 'window.auralis.playlists.list()')
      const p5AfterMergeSettings = await js<any>(win, 'window.auralis.settings.get()')
      check(
        'phase5.merge restore combines data, keeps extra items and keeps current settings',
        p5Merge?.ok === true && typeof p5Merge?.recoveryPath === 'string' && existsSync(p5Merge.recoveryPath) && !!p5FavTarget && p5AfterMergeSongs.some((s) => s.id === p5FavTarget.id && s.favorite === true) && p5AfterMergeSongs.some((s) => s.path === p5WavPost) && (!p5QueuePl || p5AfterMergePls.some((p) => p.name === 'Smoke Queue')) && p5AfterMergePls.some((p) => p.name === 'After Backup') && p5AfterMergeSettings?.theme === 'ocean',
        JSON.stringify({ ok: p5Merge?.ok, error: p5Merge?.error, playlists: p5AfterMergePls.length })
      )
      await js(win, "window.auralis.settings.update({ theme: 'ember' })")
      const p5PrevReplace = p5File ? await js<any>(win, `window.auralis.backup.preview(${JSON.stringify(p5File)}, 'replace')`) : null
      check(
        'phase5.replace preview reports replaced data',
        p5PrevReplace?.ok === true && p5PrevReplace?.counts?.settingsReplaced === true && p5PrevReplace?.counts?.playlistsRemoved >= 1,
        JSON.stringify({ counts: p5PrevReplace?.counts })
      )
      const p5Replace = p5File ? await js<any>(win, `window.auralis.backup.restore(${JSON.stringify(p5File)}, 'replace')`) : null
      await sleep(400)
      const p5AfterReplaceSongs = await js<any[]>(win, 'window.auralis.library.list()')
      const p5AfterReplacePls = await js<any[]>(win, 'window.auralis.playlists.list()')
      const p5AfterReplaceSettings = await js<any>(win, 'window.auralis.settings.get()')
      check(
        'phase5.replace restore restores backup data and keeps extra library tracks',
        p5Replace?.ok === true && !!p5Replace?.recoveryPath && existsSync(p5Replace.recoveryPath) && !p5AfterReplacePls.some((p) => p.name === 'After Backup') && p5AfterReplaceSettings?.theme === 'ocean' && p5AfterReplaceSettings?.backupDir === p5BackupDir && p5AfterReplaceSongs.some((s) => s.path === p5WavPost) && p5AfterReplaceSongs.some((s) => s.id === p5FavTarget?.id && s.favorite === true),
        JSON.stringify({ ok: p5Replace?.ok, error: p5Replace?.error, theme: p5AfterReplaceSettings?.theme, playlists: p5AfterReplacePls.length })
      )
      const p5Broken = join(p5BackupDir, 'Broken.auralis-backup')
      writeFileSync(p5Broken, '{"manifest":{"format":"auralis-backup"},"payload":{}}', 'utf8')
      const p5BrokenInspect = await js<any>(win, `window.auralis.backup.inspect(${JSON.stringify(p5Broken)})`)
      const p5BrokenRestore = await js<any>(win, `window.auralis.backup.restore(${JSON.stringify(p5Broken)}, 'replace')`)
      const p5AfterBrokenPls = await js<any[]>(win, 'window.auralis.playlists.list()')
      check(
        'phase5.corrupted backup is rejected safely without changing data',
        p5BrokenInspect?.ok === false && p5BrokenRestore?.ok === false && p5BrokenRestore?.recoveryPath === null && p5AfterBrokenPls.length === p5AfterReplacePls.length && typeof p5BrokenRestore?.error === 'string' && p5BrokenRestore.error.length > 0,
        JSON.stringify({ inspect: p5BrokenInspect?.error, restore: p5BrokenRestore?.error })
      )
      const p5Music = await js<any>(win, 'window.auralis.backup.create({ includeMusic: true })')
      const p5MusicPath: string = p5Music?.path || ''
      const p5MusicSidecar = p5MusicPath ? p5MusicPath.replace(/\.auralis-backup$/, '.music') : ''
      check(
        'phase5.optional music backup copies local files only when requested',
        p5Music?.ok === true && p5Music?.summary?.includesMusicFiles === true && (p5Music?.summary?.manifest?.counts?.musicFiles ?? 0) >= 1 && !!p5MusicSidecar && existsSync(p5MusicSidecar),
        JSON.stringify({ count: p5Music?.summary?.manifest?.counts?.musicFiles, sidecar: !!p5MusicSidecar && existsSync(p5MusicSidecar) })
      )
      const p5MusicList = await js<any[]>(win, 'window.auralis.backup.list()')
      const p5Del = p5MusicPath ? await js<any>(win, `window.auralis.backup.remove(${JSON.stringify(p5MusicPath)})`) : null
      check(
        'phase5.backup list flags invalid files and delete removes backup and music folder',
        p5MusicList.some((b) => b.valid && b.includesMusicFiles) && p5MusicList.some((b) => !b.valid) && p5Del?.ok === true && !!p5MusicPath && !existsSync(p5MusicPath) && !!p5MusicSidecar && !existsSync(p5MusicSidecar),
        JSON.stringify({ valid: p5MusicList.filter((b) => b.valid).length, invalid: p5MusicList.filter((b) => !b.valid).length })
      )

      // 14. Phase 6: accessibility, reduced motion and audio reliability regressions
      const p6Songs = (await js<any[]>(win, 'window.auralis.library.list()')).filter((s) => s.source === 'local' && s.path && !s.missing)
      const p6Ids = p6Songs.slice(0, 2).map((s) => s.id)
      await js(win, `window.__auralis?.playQueue(${JSON.stringify(p6Ids)}, 0)`)
      await sleep(500)
      const p6Playing = await js<any>(win, 'window.__auralis?.playerState()')
      await js(win, 'window.__auralis?.pause()')
      await sleep(200)
      const p6Paused = await js<any>(win, 'window.__auralis?.playerState()')
      await js(win, "window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }))")
      await sleep(400)
      const p6Resumed = await js<any>(win, 'window.__auralis?.playerState()')
      await js(win, "window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }))")
      await sleep(250)
      check(
        'phase6.play, pause and keyboard resume work',
        p6Ids.length >= 2 && p6Playing?.isPlaying === true && p6Paused?.isPlaying === false && p6Resumed?.isPlaying === true,
        JSON.stringify({ ids: p6Ids.length, playing: p6Playing?.isPlaying, paused: p6Paused?.isPlaying, resumed: p6Resumed?.isPlaying })
      )
      await js(win, `window.__auralis?.playQueue(${JSON.stringify(p6Ids)}, 1)`)
      await sleep(450)
      await js(win, 'window.__auralis?.prev()')
      await sleep(450)
      const p6Prev = await js<any>(win, 'window.__auralis?.playerState()')
      await js(win, 'window.__auralis?.next()')
      await sleep(450)
      const p6Next = await js<any>(win, 'window.__auralis?.playerState()')
      await sleep(650)
      await js(win, 'window.__auralis?.seek(0.5)')
      await sleep(350)
      const p6Seek = await js<any>(win, 'window.__auralis?.playerState()')
      await js(win, 'window.__auralis?.pause()')
      check(
        'phase6.previous, next and seek stay stable',
        p6Prev?.song?.id === p6Ids[0] && p6Next?.song?.id === p6Ids[1] && p6Seek?.currentTime >= 0.2 && p6Seek?.currentTime <= 3,
        JSON.stringify({ prev: p6Prev?.song?.id, next: p6Next?.song?.id, seek: p6Seek?.currentTime })
      )
      const p6VolBefore = Number(p6Seek?.volume)
      await js(win, 'window.__auralis?.adjustVolume(0.05)')
      await sleep(150)
      const p6VolUp = await js<any>(win, 'window.__auralis?.playerState()')
      await js(win, 'window.__auralis?.toggleMute()')
      await sleep(150)
      const p6Muted = await js<any>(win, 'window.__auralis?.playerState()')
      await js(win, 'window.__auralis?.toggleMute()')
      await sleep(150)
      await js(win, 'window.__auralis?.adjustVolume(-0.05)')
      await sleep(200)
      const p6VolBack = await js<any>(win, 'window.__auralis?.playerState()')
      check(
        'phase6.volume and mute controls respond and restore',
        Math.abs(p6VolUp.volume - Math.min(1, p6VolBefore + 0.05)) < 0.001 && p6Muted.muted === !p6Seek.muted && p6VolBack.muted === p6Seek.muted && Math.abs(p6VolBack.volume - p6VolBefore) < 0.001,
        JSON.stringify({ before: p6VolBefore, up: p6VolUp.volume, back: p6VolBack.volume, muted: p6Muted.muted })
      )
      const p6VisOff = await js<any>(win, "window.auralis.settings.update({ showVisualizer: false, eqEnabled: true, eqPreset: 'Bass Boost' })")
      const p6VisOn = await js<any>(win, "window.auralis.settings.update({ showVisualizer: true, eqEnabled: false, eqPreset: 'Flat' })")
      check(
        'phase6.visualiser and equaliser toggles save',
        p6VisOff?.showVisualizer === false && p6VisOff?.eqEnabled === true && p6VisOn?.showVisualizer === true && p6VisOn?.eqEnabled === false,
        JSON.stringify({ visOff: p6VisOff?.showVisualizer, eqOff: p6VisOn?.eqEnabled })
      )
      const p6MissingPath = join(workDir, 'Missing Track.wav')
      writeFileSync(p6MissingPath, makeWav(1, 330))
      await js(win, `window.auralis.library.importFiles(${JSON.stringify([p6MissingPath])})`)
      await sleep(500)
      await js(win, 'window.__auralis?.reloadAll()')
      await sleep(300)
      const p6MissingSong = (await js<any[]>(win, 'window.auralis.library.list()')).find((s) => s.path === p6MissingPath)
      let p6MissingState: any = null
      if (p6MissingSong) {
        rmSync(p6MissingPath, { force: true })
        await js(win, `window.__auralis?.playQueue([${p6MissingSong.id}], 0)`)
        await sleep(1500)
        p6MissingState = await js<any>(win, 'window.__auralis?.playerState()')
        await js(win, 'window.__auralis?.pause()')
        await js(win, `window.auralis.library.removeSong(${p6MissingSong.id}, false)`)
      }
      check(
        'phase6.missing music file stops safely with a clear error',
        !!p6MissingSong && typeof p6MissingState?.error === 'string' && p6MissingState.error.length > 0 && p6MissingState?.isPlaying === false,
        JSON.stringify({ found: !!p6MissingSong, error: String(p6MissingState?.error || '').slice(0, 90) })
      )

      const p6MotionOn = await js<any>(win, "window.auralis.settings.update({ reducedMotion: 'on' })")
      await js(win, 'window.__auralis?.reloadAll()')
      await sleep(300)
      const p6MotionAttr = await js<string | null>(win, 'document.documentElement.dataset.reducedMotion')
      const p6MotionOff = await js<any>(win, "window.auralis.settings.update({ reducedMotion: 'off' })")
      await js(win, 'window.__auralis?.reloadAll()')
      await sleep(300)
      const p6MotionAttrOff = await js<string | null>(win, 'document.documentElement.dataset.reducedMotion')
      await js(win, "window.auralis.settings.update({ reducedMotion: 'system' })")
      await js(win, 'window.__auralis?.reloadAll()')
      check(
        'phase6.reduced motion preference updates the document',
        p6MotionOn?.reducedMotion === 'on' && p6MotionAttr === 'true' && p6MotionOff?.reducedMotion === 'off' && p6MotionAttrOff === 'false',
        JSON.stringify({ on: p6MotionAttr, off: p6MotionAttrOff })
      )
      const p6Live = await js<any>(win, `(() => { const el = document.querySelector('[aria-label="Notifications"]'); return { live: el?.getAttribute('aria-live') || null } })()`)
      check('phase6.toasts expose a polite live region', p6Live?.live === 'polite', JSON.stringify(p6Live))

      // Focus trap and focus restore through the shortcuts dialog (a Modal).
      const p6FocusBefore = await js<any>(win, `(() => { const b = document.querySelector('aside button'); if (!b) return null; b.focus(); return { ok: document.activeElement === b } })()`)
      await js(win, 'window.__auralis?.openShortcuts()')
      await sleep(400)
      const p6Dialog = await js<any>(
        win,
        `(() => { const d = document.querySelector('[role="dialog"][aria-modal="true"]'); if (!d) return null; const items = [...d.querySelectorAll('button,a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((el) => el.getClientRects().length > 0); return { labelled: !!d.getAttribute('aria-labelledby') || !!d.getAttribute('aria-label'), inside: d.contains(document.activeElement), count: items.length } })()`
      )
      const p6Trap = await js<any>(
        win,
        `(() => { const d = document.querySelector('[role="dialog"][aria-modal="true"]'); if (!d) return null; const items = [...d.querySelectorAll('button,a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((el) => el.getClientRects().length > 0); if (!items.length) return null; items[items.length - 1].focus(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); const wrapped = document.activeElement === items[0]; items[0].focus(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })); return { wrapped, reverse: document.activeElement === items[items.length - 1] } })()`
      )
      await js(win, 'window.__auralis?.closeOverlays()')
      await sleep(400)
      const p6FocusAfter = await js<any>(win, `(() => { const b = document.querySelector('aside button'); return { restored: !!b && document.activeElement === b } })()`)
      check(
        'phase6.modal traps focus, is labelled and restores focus when closed',
        p6FocusBefore?.ok === true && p6Dialog?.inside === true && p6Dialog?.labelled === true && p6Trap?.wrapped === true && p6Trap?.reverse === true && p6FocusAfter?.restored === true,
        JSON.stringify({ dialog: p6Dialog, trap: p6Trap, restored: p6FocusAfter?.restored })
      )

      const p6Routes = ['settings', 'profile', 'import', 'downloads', 'local', 'discover', 'playlists', 'history', 'home', 'library']
      const p6UnnamedButtons: string[] = []
      const p6UnlabelledFields: string[] = []
      let p6FieldCount = 0
      for (const r of p6Routes) {
        await js(win, `window.__auralis?.go(${JSON.stringify(r)})`)
        await sleep(450)
        const sweep = await js<any>(
          win,
          `(() => {
            const visible = (el) => el.getClientRects().length > 0
            const buttons = [...document.querySelectorAll('button')].filter((b) => visible(b) && !b.disabled)
            const unnamed = buttons.filter((b) => !(b.getAttribute('aria-label') || b.getAttribute('aria-labelledby') || (b.getAttribute('title') || '').trim() || (b.textContent || '').trim())).map((b) => (b.className || '').toString().slice(0, 50) + '|' + b.innerHTML.slice(0, 40))
            const fields = [...document.querySelectorAll('input:not([type="hidden"]),select,textarea')].filter((el) => visible(el) && !el.disabled)
            const unlabelled = fields.filter((el) => !(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (el.labels && el.labels.length > 0) || (el.getAttribute('title') || '').trim())).map((el) => el.tagName + ':' + (el.getAttribute('type') || '') + ':' + (el.getAttribute('placeholder') || '').slice(0, 30))
            return { unnamed, unlabelled, fields: fields.length }
          })()`
        )
        p6FieldCount += sweep.fields
        p6UnnamedButtons.push(...sweep.unnamed.map((x: string) => r + ':' + x))
        p6UnlabelledFields.push(...sweep.unlabelled.map((x: string) => r + ':' + x))
      }
      check(
        'phase6.visible buttons and form fields have accessible names on main pages',
        p6FieldCount > 10 && p6UnnamedButtons.length === 0 && p6UnlabelledFields.length === 0,
        JSON.stringify({ fields: p6FieldCount, unnamedButtons: p6UnnamedButtons.slice(0, 5), unlabelledFields: p6UnlabelledFields.slice(0, 5) })
      )
      await js(win, `window.__auralis?.go('home')`)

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
