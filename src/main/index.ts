import { app, BrowserWindow, globalShortcut, Menu, nativeImage, Tray, type WebContents } from 'electron'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { openDbDetailed } from './db'
import { SettingStore } from './settings'
import { LibraryManager, type ScanProgress } from './library'
import { HistoryManager } from './history'
import { AuthManager } from './auth'
import { PlatformManager } from './platforms'
import { DownloadManager } from './downloads'
import { SyncManager } from './sync'
import { registerIpc, getLastMiniState, type IpcContext } from './ipc'
import { handleMediaProtocol, registerMediaScheme } from './protocol'
import { UpdateChecker } from './updater'
import { BackupManager } from './backup'
import { runHarness } from './harness'


// ---------- Environment loading (before anything reads process.env) ----------

function loadEnvFile(): void {
  const candidates = [join(process.cwd(), '.env'), join(app.getAppPath(), '.env')]
  if (app.isPackaged) candidates.push(join(dirname(app.getPath('exe')), '.env'))
  for (const file of candidates) {
    if (!existsSync(file)) continue
    try {
      const text = readFileSync(file, 'utf8')
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim()
        if (!line || line.startsWith('#')) continue
        const eq = line.indexOf('=')
        if (eq <= 0) continue
        const key = line.slice(0, eq).trim()
        let value = line.slice(eq + 1).trim()
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
        if (!(key in process.env)) process.env[key] = value
      }
    } catch (err) {
      console.warn('[env] could not read', file, err)
    }
  }
}

// ---------- App identity and data locations ----------

app.setName('Auralis')
if (process.env.AURALIS_USER_DATA) {
  app.setPath('userData', process.env.AURALIS_USER_DATA)
}

loadEnvFile()
registerMediaScheme()
// Music players must be able to start playback without a fresh click (resume, next track, media keys).
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

const gotLock = process.env.AURALIS_USER_DATA ? true : app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

const isDev = !app.isPackaged
let mainWindow: BrowserWindow | null = null
let miniWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let ctx: IpcContext | null = null
let updaterRef: UpdateChecker | null = null
let lastCloseHiddenToast = 0

function resourcesDir(): string {
  const packaged = join(process.resourcesPath, 'resources')
  if (app.isPackaged && existsSync(packaged)) return packaged
  return join(app.getAppPath(), 'resources')
}

function iconPath(): string {
  const dir = resourcesDir()
  const candidates = [join(dir, 'icons', '256x256.png'), join(dir, 'icon.png')]
  return candidates.find((p) => existsSync(p)) || candidates[1]
}

function preloadPath(): string {
  const candidates = [join(__dirname, '../preload/index.mjs'), join(__dirname, '../preload/index.js'), join(__dirname, '../preload/index.cjs')]
  return candidates.find((p) => existsSync(p)) || candidates[0]
}

function rendererUrl(hash?: string): { url?: string; file?: string; hash?: string } {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (isDev && devUrl) return { url: `${devUrl}${hash ? `#/${hash}` : ''}` }
  return { file: join(__dirname, '../renderer/index.html'), hash: hash ? `/${hash}` : undefined }
}

/** Sends a player command to the main window (tray, media keys). */
function sendPlayerCommand(cmd: Record<string, unknown>): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('mini:command-received', cmd)
}

// ---------- Windows ----------

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: '#05030c',
    title: 'Auralis',
    icon: iconPath(),
    webPreferences: {
      preload: preloadPath(),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: false
    }
  })
  win.setMenuBarVisibility(false)
  win.once('ready-to-show', () => {
    if (process.env.AURALIS_SMOKE || process.env.AURALIS_CAPTURE || !ctx?.settings.current.startMinimized) {
      win.show()
    }
  })
  win.on('maximize', () => win.webContents.send('window:maximized', true))
  win.on('unmaximize', () => win.webContents.send('window:maximized', false))
  // Electrons minimize event has no preventDefault; hide the window right after it minimizes.
  win.on('minimize', () => {
    if (!isQuitting && ctx?.settings.current.minimizeToTray) {
      win.restore()
      win.hide()
    }
  })
  win.on('close', (event) => {
    if (!isQuitting && ctx?.settings.current.closeToTray) {
      event.preventDefault()
      win.hide()
      const now = Date.now()
      if (now - lastCloseHiddenToast > 10000 && tray) {
        lastCloseHiddenToast = now
        if (process.platform === 'win32' && typeof tray.displayBalloon === 'function') {
          try {
            tray.displayBalloon({ title: 'Auralis is still playing', content: 'Auralis was minimised to the tray. Right-click the tray icon to quit.', iconType: 'info' })
          } catch {}
        }
      }
    }
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
  guardNavigation(win.webContents)

  const target = rendererUrl()
  if (target.url) void win.loadURL(target.url)
  else void win.loadFile(target.file!, { hash: target.hash })

  return win
}

/** Opens http(s) links in the default browser and denies everything else. */
function guardNavigation(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void import('electron')
        .then(({ shell }) => shell.openExternal(url))
        .catch((err) => console.warn('[window] could not open external link', err))
    }
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    if (!isNavigationAllowed(contents, url)) event.preventDefault()
  })
}

/** In development only the dev server origin may be navigated to; production pages never navigate away. */
function isNavigationAllowed(contents: WebContents, url: string): boolean {
  if (url === contents.getURL()) return true
  const dev = rendererUrl()
  if (!dev.url) return false
  try {
    const allowed = new URL(dev.url)
    const next = new URL(url)
    return (allowed.protocol === 'http:' || allowed.protocol === 'https:') && next.protocol === allowed.protocol && next.host === allowed.host
  } catch {
    return false
  }
}

function openMini(): void {
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.show()
    miniWindow.focus()
    return
  }
  miniWindow = new BrowserWindow({
    width: 420,
    height: 168,
    minWidth: 340,
    minHeight: 150,
    maxHeight: 320,
    frame: false,
    resizable: true,
    show: false,
    alwaysOnTop: ctx?.settings.current.miniAlwaysOnTop ?? true,
    backgroundColor: '#0b0720',
    title: 'Auralis Mini Player',
    icon: iconPath(),
    skipTaskbar: false,
    webPreferences: {
      preload: preloadPath(),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })
  miniWindow.setMenuBarVisibility(false)
  guardNavigation(miniWindow.webContents)
  miniWindow.once('ready-to-show', () => miniWindow?.show())
  miniWindow.webContents.on('did-finish-load', () => {
    const state = getLastMiniState()
    if (state && miniWindow && !miniWindow.isDestroyed()) miniWindow.webContents.send('mini:state', state)
  })
  miniWindow.on('closed', () => {
    miniWindow = null
  })
  const target = rendererUrl('mini')
  if (target.url) void miniWindow.loadURL(target.url)
  else void miniWindow.loadFile(target.file!, { hash: target.hash })
}

function closeMini(): void {
  if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close()
  miniWindow = null
}

function setMiniAlwaysOnTop(value: boolean): void {
  ctx?.settings.update({ miniAlwaysOnTop: value })
  if (miniWindow && !miniWindow.isDestroyed()) miniWindow.setAlwaysOnTop(value)
}

function showMain(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

// ---------- Tray and global shortcuts ----------

function buildTray(): void {
  if (tray) {
    tray.destroy()
    tray = null
  }
  try {
    const image = nativeImage.createFromPath(join(resourcesDir(), 'icons', '32x32.png'))
    tray = new Tray(image.isEmpty() ? nativeImage.createFromPath(iconPath()) : image)
    tray.setToolTip('Auralis — Music Player')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open Auralis', click: () => showMain() },
        { type: 'separator' },
        { label: 'Play / Pause', click: () => sendPlayerCommand({ type: 'toggle' }) },
        { label: 'Next track', click: () => sendPlayerCommand({ type: 'next' }) },
        { label: 'Previous track', click: () => sendPlayerCommand({ type: 'prev' }) },
        { type: 'separator' },
        {
          label: 'Quit Auralis',
          click: () => {
            isQuitting = true
            app.quit()
          }
        }
      ])
    )
    tray.on('double-click', () => showMain())
    tray.on('click', () => showMain())
  } catch (err) {
    console.warn('[tray] could not create tray icon', err)
  }
}

function registerGlobalShortcuts(): void {
  globalShortcut.unregisterAll()
  if (ctx && !ctx.settings.current.globalShortcuts) return
  const bindings: Array<[string, Record<string, unknown>]> = [
    ['MediaPlayPause', { type: 'toggle' }],
    ['MediaNextTrack', { type: 'next' }],
    ['MediaPreviousTrack', { type: 'prev' }],
    ['MediaStop', { type: 'pause' }]
  ]
  for (const [accelerator, cmd] of bindings) {
    try {
      // Only register when the key is not already owned by another application.
      if (globalShortcut.isRegistered(accelerator)) continue
      const ok = globalShortcut.register(accelerator, () => sendPlayerCommand(cmd))
      if (!ok) console.warn('[shortcuts] media key already in use:', accelerator)
    } catch (err) {
      console.warn('[shortcuts] could not register', accelerator, err)
    }
  }
}

function applyLoginItem(): void {
  try {
    // In development process.execPath is electron.exe; it needs the app path as an argument.
    const exe = process.execPath
    const args = app.isPackaged ? [] : [app.getAppPath()]
    app.setLoginItemSettings({ openAtLogin: !!ctx?.settings.current.launchOnStartup, path: exe, args })
  } catch (err) {
    console.warn('[startup] could not set login item', err)
  }
}

/** Sends scan progress to every open window. */
function emitScanProgress(progress: ScanProgress): void {
  for (const win of [mainWindow, miniWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send('library:scan-progress', progress)
  }
}

// ---------- Bootstrap ----------

async function bootstrap(): Promise<void> {
  await app.whenReady()
  handleMediaProtocol()

  const userData = app.getPath('userData')
  try {
    mkdirSync(userData, { recursive: true })
  } catch {}
  const coversDir = join(userData, 'covers')
  mkdirSync(coversDir, { recursive: true })
  const savedPlaylistsDir = app.getPath('music')
  mkdirSync(savedPlaylistsDir, { recursive: true })

  const opened = await openDbDetailed(join(userData, 'auralis.db'))
  const db = opened.db
  if (opened.backupPath) console.log('[db] backup written before migration:', opened.backupPath)
  if (opened.recoveredFromCorrupt) console.warn('[db] started with a fresh database; the unreadable file was kept as a backup')
  const settings = new SettingStore(db, savedPlaylistsDir)
  if (!settings.current.downloadDir) settings.current.downloadDir = join(savedPlaylistsDir, 'Auralis Downloads')
  try {
    mkdirSync(settings.current.downloadDir, { recursive: true })
  } catch {}

  let syncRef: SyncManager | null = null
  const notifyChanged = (): void => {
    for (const win of [mainWindow, miniWindow]) {
      if (win && !win.isDestroyed()) win.webContents.send('library:changed')
    }
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('playlists:changed')
    syncRef?.scheduleSync()
  }

  const library = new LibraryManager(db, coversDir, notifyChanged)
  try {
    library.normalizePlaylistOrder()
  } catch (err) {
    console.warn('[db] playlist order normalization skipped', err)
  }
  const history = new HistoryManager(db)
  const auth = new AuthManager(db, () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('auth:changed')
  })
  const platforms = new PlatformManager(db, () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('platforms:changed')
  })
  const downloads = new DownloadManager(
    db,
    library,
    () => settings.current.downloadDir || join(savedPlaylistsDir, 'Auralis Downloads'),
    () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('downloads:update')
    }
  )
  const sync = new SyncManager(
    db,
    settings,
    library,
    () => {
      const acc = auth.current()
      return acc ? { username: acc.username, email: acc.email } : null
    },
    () => {
      notifyChanged()
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('sync:applied')
    }
  )
  syncRef = sync
  sync.onStatus((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('sync:status-changed', status)
  })
  const updater = new UpdateChecker(
    () => app.getVersion(),
    (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('updates:status', status)
    }
  )
  updaterRef = updater
  const backup = new BackupManager(db, settings, coversDir, join(userData, 'recovery-backups'), app.getVersion(), {
    onProgress: (progress) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('backup:progress', progress)
    }
  })

  ctx = {
    db,
    settings,
    library,
    history,
    auth,
    platforms,
    downloads,
    sync,
    backup,
    coversDir,
    resourcesDir: resourcesDir(),
    getMainWindow: () => mainWindow,
    getMiniWindow: () => miniWindow,
    openMini,
    closeMini,
    setMiniAlwaysOnTop,
    checkUpdates: () => updater.check(),
    getUpdateStatus: () => updater.lastStatus,
    emitScanProgress,
    refreshIntegration: () => {
      buildTray()
      registerGlobalShortcuts()
      applyLoginItem()
      library.watchFolders(settings.current.autoScanFolders ? settings.current.libraryFolders : [])
    }
  }

  registerIpc(ctx)
  mainWindow = createMainWindow()
  buildTray()
  registerGlobalShortcuts()
  applyLoginItem()

  // Background tasks that must not delay the first paint.
  setTimeout(() => {
    if (settings.current.autoScanFolders) library.watchFolders(settings.current.libraryFolders)
    if (settings.current.autoScanOnStartup && settings.current.libraryFolders.length) {
      void library
        .scanFolders(settings.current.libraryFolders, { onProgress: emitScanProgress })
        .then((res) => {
          if (res.added || res.updated) notifyChanged()
        })
        .catch((err) => console.warn('[library] startup scan failed', err))
    }
  }, 1500)
  setTimeout(() => {
    if (settings.current.syncEnabled && sync.hasCredentials()) void sync.run()
  }, 3000)
  // Automatic update check: once after startup, then every 6 hours.
  updater.startAuto(() => ctx?.settings.current.autoCheckUpdates !== false)

  if (process.env.AURALIS_SMOKE || process.env.AURALIS_CAPTURE) {
    void runHarness(mainWindow, ctx)
  }
}

app.on('second-instance', () => showMain())
app.on('activate', () => showMain())
app.on('window-all-closed', () => {
  app.quit()
})
app.on('before-quit', () => {
  isQuitting = true
  try {
    ctx?.auth.endEphemeralSessions()
    updaterRef?.stopAuto()
    ctx?.library.close()
    ctx?.downloads.shutdown()
    ctx?.sync.shutdown()
    globalShortcut.unregisterAll()
    if (tray) {
      tray.destroy()
      tray = null
    }
    ctx?.db.close()
  } catch (err) {
    console.warn('[quit] cleanup error', err)
  }
})

void bootstrap().catch((err) => {
  console.error('[boot] fatal error', err)
  app.quit()
})
