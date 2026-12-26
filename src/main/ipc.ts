import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Db } from './db'
import type { SettingStore } from './settings'
import type { LibraryManager, ScanProgress } from './library'
import type { HistoryManager } from './history'
import type { AuthManager } from './auth'
import type { PlatformManager } from './platforms'
import type { DownloadManager } from './downloads'
import type { SyncManager } from './sync'
import type { BackupManager } from './backup'
import type {
  AppInfo,
  AppSettings,
  DownloadStartOptions,
  ExternalContent,
  MiniPlayerState,
  PlayerCommand,
  SongPatch,
  SyncStatus,
  UpdateStatus
} from '../shared/types'
import { lookupLyrics } from './lyrics'
import { hasTimestamps } from '../shared/lrc'
import { isAudioFile } from '../shared/url-detect'
import { isHttpUrl } from '../shared/validation'

export interface IpcContext {
  db: Db
  settings: SettingStore
  library: LibraryManager
  history: HistoryManager
  auth: AuthManager
  platforms: PlatformManager
  downloads: DownloadManager
  sync: SyncManager
  backup: BackupManager
  coversDir: string
  resourcesDir: string
  getMainWindow: () => BrowserWindow | null
  getMiniWindow: () => BrowserWindow | null
  openMini: () => void
  closeMini: () => void
  setMiniAlwaysOnTop: (value: boolean) => void
  refreshIntegration: () => void
  checkUpdates: () => Promise<UpdateStatus>
  getUpdateStatus: () => UpdateStatus | null
  emitScanProgress: (progress: ScanProgress) => void
}

let lastMiniState: MiniPlayerState | null = null

export function getLastMiniState(): MiniPlayerState | null {
  return lastMiniState
}

const AUDIO_FILTERS = [
  { name: 'Audio files', extensions: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus'] },
  { name: 'All files', extensions: ['*'] }
]

export function registerIpc(ctx: IpcContext): void {
  const senderWindow = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): BrowserWindow | null =>
    BrowserWindow.fromWebContents(event.sender)

  const sendToMain = (channel: string, ...args: unknown[]): void => {
    const win = ctx.getMainWindow()
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
  }

  // ---------------- App / window ----------------

  ipcMain.handle('app:info', (): AppInfo => ({
    name: 'Auralis',
    version: app.getVersion(),
    platform: process.platform,
    dataDir: app.getPath('userData'),
    coversDir: ctx.coversDir,
    downloadsDir: ctx.settings.current.downloadDir,
    savedPlaylistsDir: app.getPath('music'),
    isDev: !app.isPackaged
  }))

  ipcMain.on('window:minimize', (event) => senderWindow(event)?.minimize())
  ipcMain.on('window:toggle-maximize', (event) => {
    const win = senderWindow(event)
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on('window:close', (event) => senderWindow(event)?.close())
  ipcMain.handle('window:is-maximized', (event) => senderWindow(event)?.isMaximized() ?? false)

  ipcMain.handle('app:open-external', async (_event, url: string) => {
    if (typeof url !== 'string' || !isHttpUrl(url)) throw new Error('Only http and https links can be opened.')
    await shell.openExternal(url)
  })
  ipcMain.handle('app:open-path', async (_event, path: string) => {
    if (typeof path !== 'string' || !existsSync(path)) return 'Path does not exist.'
    return shell.openPath(path)
  })
  ipcMain.on('app:show-item', (_event, path: string) => {
    if (typeof path === 'string' && existsSync(path)) shell.showItemInFolder(path)
  })

  // ---------------- Settings ----------------

  ipcMain.handle('settings:get', () => ctx.settings.current)
  ipcMain.handle('settings:update', (_event, patch: Partial<AppSettings>) => {
    const before = ctx.settings.current
    let updated: AppSettings
    try {
      updated = ctx.settings.update(patch || {})
    } catch (err) {
      console.error('[settings] update failed', err)
      return before
    }
    if (JSON.stringify(before.libraryFolders) !== JSON.stringify(updated.libraryFolders)) {
      ctx.library.watchFolders(updated.autoScanFolders ? updated.libraryFolders : [])
    }
    if (before.autoScanFolders !== updated.autoScanFolders || before.globalShortcuts !== updated.globalShortcuts || before.launchOnStartup !== updated.launchOnStartup) {
      ctx.refreshIntegration()
    }
    if (updated.downloadDir) {
      try {
        mkdirSync(updated.downloadDir, { recursive: true })
      } catch {}
    }
    ctx.sync.scheduleSync()
    return updated
  })

  // ---------------- Library ----------------

  ipcMain.handle('library:list', () => ctx.library.listSongs())

  const pickAudioFiles = async (parent: BrowserWindow | null): Promise<string[]> => {
    const res = await dialog.showOpenDialog(parent ?? undefined!, {
      title: 'Import music files',
      properties: ['openFile', 'multiSelections'],
      filters: AUDIO_FILTERS
    })
    return res.canceled ? [] : res.filePaths.filter(isAudioFile)
  }

  ipcMain.handle('library:import-files', async (event, paths?: string[]) => {
    let files = Array.isArray(paths) && paths.length ? paths : await pickAudioFiles(senderWindow(event))
    if (!files.length && !Array.isArray(paths)) return null
    files = files.filter((f) => typeof f === 'string' && isAudioFile(f))
    if (!files.length) return { added: 0, updated: 0, skipped: 0, errors: [] }
    try {
      return await ctx.library.importFiles(files)
    } catch (err) {
      console.error('[library] import failed', err)
      return { added: 0, updated: 0, skipped: files.length, errors: ['Import failed. See the log for details.'] }
    }
  })

  ipcMain.handle('library:import-folder', async (event, folder?: string) => {
    let dir = folder
    if (!dir) {
      const res = await dialog.showOpenDialog(senderWindow(event) ?? undefined!, { title: 'Import a music folder', properties: ['openDirectory'] })
      if (res.canceled || !res.filePaths[0]) return null
      dir = res.filePaths[0]
    }
    try {
      return await ctx.library.importFolder(dir)
    } catch (err) {
      console.error('[library] folder import failed', err)
      return { added: 0, updated: 0, skipped: 0, errors: ['Folder could not be imported. Check that it exists and can be read.'] }
    }
  })

  ipcMain.handle('library:add-folder', async (event, folder?: string) => {
    let dir = folder
    if (!dir) {
      const res = await dialog.showOpenDialog(senderWindow(event) ?? undefined!, { title: 'Add a music library folder', properties: ['openDirectory'] })
      if (res.canceled || !res.filePaths[0]) return null
      dir = res.filePaths[0]
    }
    if (!existsSync(dir)) return { folder: dir, result: { added: 0, updated: 0, skipped: 0, errors: [`Folder not found: ${dir}`] } }
    let result: { added: number; updated: number; skipped: number; errors: string[] } = { added: 0, updated: 0, skipped: 0, errors: [] }
    try {
      if (ctx.library.isScanning()) {
        result = await ctx.library.importFolder(dir)
      } else {
        result = await ctx.library.scanFolder(dir, { onProgress: ctx.emitScanProgress }).promise
      }
    } catch (err) {
      console.error('[library] add folder scan failed', err)
      result = { added: 0, updated: 0, skipped: 0, errors: ['Folder could not be scanned. Check that it exists and can be read.'] }
    }
    const folders = ctx.settings.current.libraryFolders
    if (!folders.includes(dir)) {
      const updated = ctx.settings.update({ libraryFolders: [...folders, dir] })
      ctx.library.watchFolders(updated.autoScanFolders ? updated.libraryFolders : [])
    }
    return { folder: dir, result }
  })

  ipcMain.handle('library:remove-folder', (_event, folder: string) => {
    const updated = ctx.settings.update({ libraryFolders: ctx.settings.current.libraryFolders.filter((f) => f !== folder) })
    ctx.library.watchFolders(updated.autoScanFolders ? updated.libraryFolders : [])
  })

  // Scans run in the background; progress is sent on 'library:scan-progress'.
  // A second call while a scan is running returns at once instead of starting another scan.
  ipcMain.handle('library:scan-folders', async () => {
    if (ctx.library.isScanning()) return { added: 0, updated: 0, skipped: 0, errors: [] }
    try {
      return await ctx.library.scanFolders(ctx.settings.current.libraryFolders, { onProgress: ctx.emitScanProgress })
    } catch (err) {
      console.error('[library] scan failed', err)
      return { added: 0, updated: 0, skipped: 0, errors: ['The library scan could not be completed.'] }
    }
  })

  ipcMain.handle('library:cancel-scan', () => {
    ctx.library.cancelScan()
  })

  ipcMain.handle('library:is-scanning', () => ctx.library.isScanning())

  ipcMain.handle('library:remove-song', (_event, id: number, deleteFile: boolean) => ctx.library.removeSong(id, !!deleteFile))
  ipcMain.handle('library:update-song', (_event, id: number, patch: SongPatch) => ctx.library.updateSong(id, patch || {}))
  ipcMain.handle('library:set-favorite', (_event, id: number, favorite: boolean) => ctx.library.setFavorite(id, !!favorite))

  ipcMain.handle('library:find-duplicates', () => ctx.library.findDuplicateSongs())
  ipcMain.handle('library:find-missing-metadata', () => ctx.library.findMissingMetadata())
  ipcMain.handle('library:write-tags-to-file', async (_event, songId: number, patch: SongPatch) => {
    const res = await ctx.library.writeMetadataToFile(songId, patch || {})
    if (res.ok) ctx.sync.scheduleSync()
    return res
  })

  ipcMain.handle('library:set-cover', async (event, songId: number) => {
    const res = await dialog.showOpenDialog(senderWindow(event) ?? undefined!, {
      title: 'Choose album artwork',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }]
    })
    if (res.canceled || !res.filePaths[0]) return null
    const img = await ctx.library.importImageFile(res.filePaths[0])
    return ctx.library.setCoverFromBuffer(songId, img.buffer, img.mime)
  })

  // ---------------- Playlists ----------------

  ipcMain.handle('playlists:list', () => ctx.library.listPlaylists().map((p) => ctx.library.getPlaylist(p.id)).filter(Boolean))
  ipcMain.handle('playlists:create', (_event, name: string, songIds?: number[]) => ctx.library.createPlaylist(name, Array.isArray(songIds) ? songIds : []))
  ipcMain.handle('playlists:rename', (_event, id: number, name: string, description?: string) => ctx.library.renamePlaylist(id, name, description))
  ipcMain.handle('playlists:remove', (_event, id: number) => ctx.library.deletePlaylist(id))
  ipcMain.handle('playlists:duplicate', (_event, id: number) => ctx.library.duplicatePlaylist(id))
  ipcMain.handle('playlists:add-songs', (_event, id: number, songIds: number[]) => ctx.library.addSongsToPlaylist(id, songIds || []))
  ipcMain.handle('playlists:remove-song', (_event, id: number, songId: number) => ctx.library.removeSongFromPlaylist(id, songId))
  ipcMain.handle('playlists:reorder', (_event, id: number, songIds: number[]) => ctx.library.reorderPlaylist(id, songIds || []))
  ipcMain.handle('playlists:remove-songs', (_event, id: number, songIds: number[]) => ctx.library.removeSongsFromPlaylist(id, songIds || []))
  ipcMain.handle('playlists:list-sorted', (_event, folderId: number | null, key: string) => ctx.library.listPlaylistsSorted(folderId ?? null, (key || 'manual') as never))
  ipcMain.handle('playlists:folders', () => ctx.library.listPlaylistFolders())
  ipcMain.handle('playlists:create-folder', (_event, name: string) => ctx.library.createPlaylistFolder(name || ''))
  ipcMain.handle('playlists:rename-folder', (_event, id: number, name: string) => ctx.library.renamePlaylistFolder(id, name || ''))
  ipcMain.handle('playlists:delete-folder', (_event, id: number) => ctx.library.deletePlaylistFolder(id))
  ipcMain.handle('playlists:move-to-folder', (_event, id: number, folderId: number | null) => ctx.library.movePlaylistToFolder(id, folderId ?? null))
  ipcMain.handle('playlists:sort', (_event, folderId: number | null, key: string) => ctx.library.sortPlaylists(folderId ?? null, (key || 'manual') as never))
  ipcMain.handle('playlists:set-sort-order', (_event, orderedIds: number[]) => ctx.library.setPlaylistSortOrder(orderedIds || []))
  ipcMain.handle('playlists:set-cover', async (event, id: number) => {
    const res = await dialog.showOpenDialog(senderWindow(event) ?? undefined!, {
      title: 'Choose playlist artwork',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }]
    })
    if (res.canceled || !res.filePaths[0]) return null
    const img = await ctx.library.importImageFile(res.filePaths[0])
    const coverPath = ctx.library.saveCoverBuffer(img.buffer, img.mime)
    ctx.library.setPlaylistCover(id, coverPath)
    return ctx.library.getPlaylist(id)
  })

  // ---------------- History / lyrics ----------------

  ipcMain.handle('history:list', (_event, limit?: number) => ctx.history.list(limit || 300))
  ipcMain.handle('history:record', (_event, songId: number, durationPlayed: number) => {
    try {
      ctx.history.record(songId, Number(durationPlayed) || 0)
    } catch (err) {
      console.error('[history] could not record listen', err)
      return
    }
    ctx.sync.scheduleSync()
    sendToMain('library:changed')
  })
  ipcMain.handle('history:stats', () => ctx.history.stats())
  ipcMain.handle('history:clear', () => {
    ctx.history.clear()
    sendToMain('library:changed')
  })

  ipcMain.handle('lyrics:import-lrc', async (event, songId: number) => {
    const res = await dialog.showOpenDialog(senderWindow(event) ?? undefined!, {
      title: 'Import lyrics file',
      properties: ['openFile'],
      filters: [{ name: 'Lyrics', extensions: ['lrc', 'txt'] }]
    })
    if (res.canceled || !res.filePaths[0]) return null
    let text = readFileSync(res.filePaths[0], 'utf8')
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
    return ctx.library.updateSong(songId, { lyrics: text, lyricsSynced: hasTimestamps(text) })
  })
  ipcMain.handle('lyrics:save', (_event, songId: number, text: string, synced: boolean) =>
    ctx.library.updateSong(songId, { lyrics: text ?? '', lyricsSynced: !!synced })
  )
  ipcMain.handle('lyrics:fetch', async (_event, songId: number, force?: boolean) => {
    const song = ctx.library.getSong(songId)
    if (!song) return null
    if (song.lyrics && !force) return song
    if (song.source !== 'local') return null
    let found
    try {
      found = await lookupLyrics(song)
    } catch (err) {
      console.warn('[lyrics] lookup failed', (err as Error).message)
      return null
    }
    if (!found) return null
    const updated = ctx.library.updateSong(songId, { lyrics: found.lyrics, lyricsSynced: found.synced })
    if (updated) ctx.sync.scheduleSync()
    return updated
  })

  // ---------------- Updates ----------------

  ipcMain.handle('updates:check', () => ctx.checkUpdates())
  ipcMain.handle('updates:status', () => ctx.getUpdateStatus())

  // ---------------- Auth ----------------

  ipcMain.handle('auth:register', (_event, input) => ctx.auth.register(input || {}))
  ipcMain.handle('auth:login', (_event, input) => ctx.auth.login(input || {}))
  ipcMain.handle('auth:logout', () => {
    ctx.auth.logout()
    sendToMain('auth:changed')
  })
  ipcMain.handle('auth:current', () => {
    ctx.auth.touchSession()
    return ctx.auth.current()
  })
  ipcMain.handle('auth:update-profile', (_event, patch) => ctx.auth.updateProfile(patch || {}))
  ipcMain.handle('auth:set-avatar', async (event) => {
    const res = await dialog.showOpenDialog(senderWindow(event) ?? undefined!, {
      title: 'Choose a profile picture',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }]
    })
    if (res.canceled || !res.filePaths[0]) return null
    const img = await ctx.library.importImageFile(res.filePaths[0])
    return ctx.auth.setAvatar(img.buffer, img.mime, (data, mime) => ctx.library.saveCoverBuffer(data, mime))
  })
  ipcMain.handle('auth:change-username', (_event, username: string, password: string) => ctx.auth.changeUsername(username, password))
  ipcMain.handle('auth:change-email', (_event, email: string, password: string) => ctx.auth.changeEmail(email, password))
  ipcMain.handle('auth:change-password', (_event, currentPassword: string, newPassword: string, confirmPassword: string) =>
    ctx.auth.changePassword(currentPassword, newPassword, confirmPassword)
  )
  ipcMain.handle('auth:reset-password', (_event, input) => ctx.auth.resetPasswordWithRecovery(input || {}))
  ipcMain.handle('auth:delete-account', (_event, password: string) => ctx.auth.deleteAccount(password))
  ipcMain.handle('auth:sessions', () => ctx.auth.listSessions())
  ipcMain.handle('auth:revoke-session', (_event, id: string) => ctx.auth.revokeSession(id))

  // ---------------- Platforms ----------------

  ipcMain.handle('platforms:list', () => ctx.platforms.listStatuses())
  ipcMain.handle('platforms:connect', async (event, id: string) => ctx.platforms.connect(id, senderWindow(event)))
  ipcMain.handle('platforms:disconnect', (_event, id: string) => ctx.platforms.disconnect(id))
  ipcMain.handle('platforms:resolve-url', (_event, url: string) => ctx.platforms.resolveUrl(String(url || '')))
  ipcMain.handle('platforms:search', (_event, platform: string, query: string) => ctx.platforms.search(platform, query))
  ipcMain.handle('platforms:import-content', (_event, content: ExternalContent) => {
    const result = ctx.platforms.importContent(content, ctx.library)
    ctx.sync.scheduleSync()
    return result
  })

  // ---------------- Downloads ----------------

  ipcMain.handle('downloads:list', () => ctx.downloads.list())
  ipcMain.handle('downloads:start', (_event, opts: DownloadStartOptions) => ctx.downloads.start(opts || ({} as DownloadStartOptions)))
  ipcMain.handle('downloads:pause', (_event, id: number) => ctx.downloads.pause(id))
  ipcMain.handle('downloads:resume', (_event, id: number) => ctx.downloads.resume(id))
  ipcMain.handle('downloads:cancel', (_event, id: number) => ctx.downloads.cancel(id))
  ipcMain.handle('downloads:remove', (_event, id: number) => ctx.downloads.remove(id))
  ipcMain.handle('downloads:clear-completed', () => ctx.downloads.clearCompleted())
  ipcMain.handle('downloads:choose-dir', async (event) => {
    const res = await dialog.showOpenDialog(senderWindow(event) ?? undefined!, {
      title: 'Choose the download folder',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: ctx.settings.current.downloadDir
    })
    if (res.canceled || !res.filePaths[0]) return null
    ctx.settings.update({ downloadDir: res.filePaths[0] })
    return res.filePaths[0]
  })

  // ---------------- Sync ----------------

  ipcMain.handle('sync:status', () => ctx.sync.getStatus())
  ipcMain.handle('sync:enable', async (_event, password: string) => {
    const status = await ctx.sync.enable(String(password || ''))
    sendToMain('library:changed')
    return status
  })
  ipcMain.handle('sync:disable', () => ctx.sync.disable())
  ipcMain.handle('sync:run', async () => {
    const status = await ctx.sync.run()
    sendToMain('library:changed')
    return status
  })
  ipcMain.handle('sync:update-server-url', (_event, url: string) => {
    ctx.sync.updateServerUrl(String(url || '').trim())
    return ctx.sync.disable()
  })

  // ---------------- Backup & restore ----------------

  ipcMain.handle('backup:list', () => ctx.backup.listBackups())

  ipcMain.handle('backup:choose-folder', async (event) => {
    const res = await dialog.showOpenDialog(senderWindow(event) ?? undefined!, {
      title: 'Choose a backup folder',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: ctx.settings.current.backupDir
    })
    if (res.canceled || !res.filePaths[0]) return null
    const folder = res.filePaths[0]
    ctx.settings.update({ backupDir: folder })
    try {
      mkdirSync(folder, { recursive: true })
    } catch {}
    return folder
  })

  ipcMain.handle('backup:choose-file', async (event) => {
    const res = await dialog.showOpenDialog(senderWindow(event) ?? undefined!, {
      title: 'Choose an Auralis backup',
      properties: ['openFile'],
      filters: [{ name: 'Auralis backups', extensions: ['auralis-backup'] }]
    })
    if (res.canceled || !res.filePaths[0]) return null
    return res.filePaths[0]
  })

  ipcMain.handle('backup:inspect', (_event, file: string) => ctx.backup.inspectBackup(file))

  ipcMain.handle('backup:preview', (_event, file: string, mode: 'merge' | 'replace') => ctx.backup.previewRestore(file, mode))

  ipcMain.handle('backup:create', (_event, options?: { includeMusic?: boolean }) =>
    ctx.backup.createBackup({ includeMusic: !!options?.includeMusic })
  )

  ipcMain.handle('backup:remove', (_event, file: string) => ctx.backup.deleteBackup(file))

  ipcMain.handle('backup:restore', async (_event, file: string, mode: 'merge' | 'replace') => {
    const result = await ctx.backup.restoreBackup(file, mode)
    if (result.ok) {
      const current = ctx.settings.current
      if (current.libraryFolders.length) ctx.library.watchFolders(current.autoScanFolders ? current.libraryFolders : [])
      if (current.downloadDir) {
        try {
          mkdirSync(current.downloadDir, { recursive: true })
        } catch {}
      }
      ctx.refreshIntegration()
      ctx.sync.scheduleSync()
      sendToMain('library:changed')
      sendToMain('playlists:changed')
    }
    return result
  })

  // ---------------- Mini player ----------------

  ipcMain.on('mini:open', () => ctx.openMini())
  ipcMain.on('mini:close', () => ctx.closeMini())
  ipcMain.on('mini:set-always-on-top', (_event, value: boolean) => ctx.setMiniAlwaysOnTop(!!value))
  ipcMain.on('mini:report-state', (_event, state: MiniPlayerState) => {
    lastMiniState = state
    const mini = ctx.getMiniWindow()
    if (mini && !mini.isDestroyed()) mini.webContents.send('mini:state', state)
  })
  ipcMain.on('mini:command', (_event, cmd: PlayerCommand) => {
    if (cmd && cmd.type === 'open-main') {
      const main = ctx.getMainWindow()
      if (main) {
        if (main.isMinimized()) main.restore()
        main.show()
        main.focus()
      }
      return
    }
    sendToMain('mini:command-received', cmd)
  })
}

export function broadcast(channel: string, ...args: unknown[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, ...args)
  }
}

export function userDownloadsDir(settings: SettingStore, fallbackBase: string): string {
  return settings.current.downloadDir || join(fallbackBase, 'Auralis Downloads')
}

export type { SyncStatus }
