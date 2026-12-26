import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AuralisApi } from '../shared/api'

const invoke = <T = unknown>(channel: string, ...args: unknown[]): Promise<T> => ipcRenderer.invoke(channel, ...args) as Promise<T>

function on<T extends unknown[]>(channel: string, cb: (...args: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, ...args: unknown[]): void => cb(...(args as T))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: AuralisApi = {
  app: {
    info: () => invoke('app:info'),
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => invoke('window:is-maximized'),
    openExternal: (url) => invoke('app:open-external', url),
    openPath: (path) => invoke('app:open-path', path),
    showItemInFolder: (path) => ipcRenderer.send('app:show-item', path),
    pathForFile: (file) => {
      try {
        return webUtils.getPathForFile(file as File)
      } catch {
        return ''
      }
    },
    onMaximizeChange: (cb) => on<[boolean]>('window:maximized', cb),
    onNavigate: (cb) => on<[string]>('app:navigate', cb)
  },
  settings: {
    get: () => invoke('settings:get'),
    update: (patch) => invoke('settings:update', patch)
  },
  backup: {
    list: () => invoke('backup:list'),
    chooseFolder: () => invoke('backup:choose-folder'),
    chooseFile: () => invoke('backup:choose-file'),
    inspect: (path) => invoke('backup:inspect', path),
    preview: (path, mode) => invoke('backup:preview', path, mode),
    create: (options) => invoke('backup:create', options),
    restore: (path, mode) => invoke('backup:restore', path, mode),
    remove: (path) => invoke('backup:remove', path),
    onProgress: (cb) => on<[Parameters<typeof cb>[0]]>('backup:progress', cb)
  },
  library: {
    list: () => invoke('library:list'),
    importFiles: (paths) => invoke('library:import-files', paths),
    importFolder: (folder) => invoke('library:import-folder', folder),
    addFolder: (folder) => invoke('library:add-folder', folder),
    removeFolder: (folder) => invoke('library:remove-folder', folder),
    scanFolders: () => invoke('library:scan-folders'),
    cancelScan: () => invoke('library:cancel-scan'),
    isScanning: () => invoke('library:is-scanning'),
    onScanProgress: (cb) => on<[Parameters<typeof cb>[0]]>('library:scan-progress', cb),
    removeSong: (id, deleteFile) => invoke('library:remove-song', id, deleteFile),
    updateSong: (id, patch) => invoke('library:update-song', id, patch),
    setFavorite: (id, favorite) => invoke('library:set-favorite', id, favorite),
    setCover: (songId) => invoke('library:set-cover', songId),
    findDuplicates: () => invoke('library:find-duplicates'),
    findMissingMetadata: () => invoke('library:find-missing-metadata'),
    writeTagsToFile: (songId, patch) => invoke('library:write-tags-to-file', songId, patch),
    onChanged: (cb) => on<[]>('library:changed', cb)
  },
  playlists: {
    list: () => invoke('playlists:list'),
    listSorted: (folderId, key) => invoke('playlists:list-sorted', folderId, key),
    create: (name, songIds) => invoke('playlists:create', name, songIds),
    rename: (id, name, description) => invoke('playlists:rename', id, name, description),
    remove: (id) => invoke('playlists:remove', id),
    duplicate: (id) => invoke('playlists:duplicate', id),
    addSongs: (id, songIds) => invoke('playlists:add-songs', id, songIds),
    removeSong: (id, songId) => invoke('playlists:remove-song', id, songId),
    removeSongs: (id, songIds) => invoke('playlists:remove-songs', id, songIds),
    reorder: (id, songIds) => invoke('playlists:reorder', id, songIds),
    setCover: (id) => invoke('playlists:set-cover', id),
    folders: () => invoke('playlists:folders'),
    createFolder: (name) => invoke('playlists:create-folder', name),
    renameFolder: (id, name) => invoke('playlists:rename-folder', id, name),
    deleteFolder: (id) => invoke('playlists:delete-folder', id),
    moveToFolder: (id, folderId) => invoke('playlists:move-to-folder', id, folderId),
    sort: (folderId, key) => invoke('playlists:sort', folderId, key),
    setSortOrder: (orderedIds) => invoke('playlists:set-sort-order', orderedIds),
    onChanged: (cb) => on<[]>('playlists:changed', cb)
  },
  history: {
    list: (limit) => invoke('history:list', limit),
    record: (songId, durationPlayed) => invoke('history:record', songId, durationPlayed),
    stats: () => invoke('history:stats'),
    clear: () => invoke('history:clear')
  },
  lyrics: {
    importLrc: (songId) => invoke('lyrics:import-lrc', songId),
    save: (songId, text, synced) => invoke('lyrics:save', songId, text, synced),
    fetch: (songId, force) => invoke('lyrics:fetch', songId, force)
  },
  updates: {
    check: () => invoke('updates:check'),
    status: () => invoke('updates:status'),
    onStatus: (cb) => on<[Parameters<typeof cb>[0]]>('updates:status', cb)
  },
  auth: {
    register: (input) => invoke('auth:register', input),
    login: (input) => invoke('auth:login', input),
    logout: () => invoke('auth:logout'),
    current: () => invoke('auth:current'),
    updateProfile: (patch) => invoke('auth:update-profile', patch),
    setAvatar: () => invoke('auth:set-avatar'),
    changeUsername: (username, password) => invoke('auth:change-username', username, password),
    changeEmail: (email, password) => invoke('auth:change-email', email, password),
    changePassword: (currentPassword, newPassword, confirmPassword) => invoke('auth:change-password', currentPassword, newPassword, confirmPassword),
    resetPassword: (input) => invoke('auth:reset-password', input),
    deleteAccount: (password) => invoke('auth:delete-account', password),
    sessions: () => invoke('auth:sessions'),
    revokeSession: (id) => invoke('auth:revoke-session', id)
  },
  platforms: {
    list: () => invoke('platforms:list'),
    connect: (id) => invoke('platforms:connect', id),
    disconnect: (id) => invoke('platforms:disconnect', id),
    resolveUrl: (url) => invoke('platforms:resolve-url', url),
    search: (platform, query) => invoke('platforms:search', platform, query),
    importContent: (content) => invoke('platforms:import-content', content),
    onChanged: (cb) => on<[]>('platforms:changed', cb)
  },
  downloads: {
    list: () => invoke('downloads:list'),
    start: (opts) => invoke('downloads:start', opts),
    pause: (id) => invoke('downloads:pause', id),
    resume: (id) => invoke('downloads:resume', id),
    cancel: (id) => invoke('downloads:cancel', id),
    remove: (id) => invoke('downloads:remove', id),
    clearCompleted: () => invoke('downloads:clear-completed'),
    chooseDir: () => invoke('downloads:choose-dir'),
    onUpdate: (cb) => on<[]>('downloads:update', cb)
  },
  sync: {
    status: () => invoke('sync:status'),
    enable: (password) => invoke('sync:enable', password),
    disable: () => invoke('sync:disable'),
    run: () => invoke('sync:run'),
    updateServerUrl: (url) => invoke('sync:update-server-url', url),
    onStatus: (cb) => on<[Parameters<typeof cb>[0]]>('sync:status-changed', cb),
    onApplied: (cb) => on<[]>('sync:applied', cb)
  },
  mini: {
    open: () => ipcRenderer.send('mini:open'),
    close: () => ipcRenderer.send('mini:close'),
    setAlwaysOnTop: (value) => ipcRenderer.send('mini:set-always-on-top', value),
    reportState: (state) => ipcRenderer.send('mini:report-state', state),
    sendCommand: (cmd) => ipcRenderer.send('mini:command', cmd),
    onCommand: (cb) => on<[Parameters<typeof cb>[0]]>('mini:command-received', cb),
    onState: (cb) => on<[Parameters<typeof cb>[0]]>('mini:state', cb)
  }
}

contextBridge.exposeInMainWorld('auralis', api)
