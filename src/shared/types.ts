// Shared types used by the main process, preload bridge and renderer.

export type SongSource = 'local' | 'platform'

export interface Song {
  id: number
  path: string
  title: string
  artist: string
  album: string
  albumArtist: string
  genre: string
  year: number | null
  trackNo: number | null
  discNo: number | null
  duration: number
  bitrate: number | null
  sampleRate: number | null
  codec: string
  format: string
  size: number
  coverPath: string | null
  coverUrl: string | null
  lyrics: string | null
  lyricsSynced: boolean
  addedAt: number
  updatedAt: number
  playCount: number
  lastPlayedAt: number | null
  favorite: boolean
  source: SongSource
  platform: string | null
  externalId: string | null
  externalUrl: string | null
  streamOnly: boolean
  missing: boolean
}

export type SongPatch = Partial<
  Pick<
    Song,
    'title' | 'artist' | 'album' | 'albumArtist' | 'genre' | 'year' | 'trackNo' | 'discNo' | 'coverPath' | 'lyrics' | 'lyricsSynced'
  >
> & { coverUrl?: string | null }


export interface Playlist {
  id: number
  name: string
  description: string
  coverPath: string | null
  coverUrl: string | null
  createdAt: number
  updatedAt: number
  source: SongSource
  platform: string | null
  externalUrl: string | null
  folderId: number | null
  sortOrder: number
  trackCount: number
}

export interface PlaylistFolder {
  id: number
  name: string
  position: number
  createdAt: number
  updatedAt: number
}

export type PlaylistSortKey = 'manual' | 'name' | 'created' | 'updated' | 'tracks'

export interface DuplicateGroup {
  key: string
  reason: 'hash' | 'size-title'
  songs: Song[]
}

export type MissingField = 'title' | 'artist' | 'album' | 'albumArtist' | 'genre' | 'year' | 'trackNo' | 'artwork'

export interface MissingMetadataRow {
  song: Song
  missing: MissingField[]
}

export interface FileTagWriteResult {
  ok: boolean
  error?: string
  song?: Song | null
  backupPath?: string
}

export interface PlaylistWithSongs extends Playlist {
  songs: Song[]
}

export interface HistoryEntry {
  id: number
  songId: number
  playedAt: number
  durationPlayed: number
  song: Song | null
}

export interface ListeningStats {
  totalSeconds: number
  totalPlays: number
  uniqueSongs: number
  topSongs: Array<{ song: Song; plays: number; seconds: number }>
  topArtists: Array<{ artist: string; plays: number; seconds: number }>
  daily: Array<{ day: string; seconds: number }>
}

export interface Account {
  id: number
  username: string
  email: string
  displayName: string
  bio: string
  avatarPath: string | null
  createdAt: number
  updatedAt: number
}

export interface SessionInfo {
  id: string
  deviceName: string
  createdAt: number
  lastActiveAt: number
  current: boolean
}

export interface AuthResult {
  ok: boolean
  error?: string
  account?: Account
  recoveryCode?: string
  sessionId?: string
}

export type DownloadStatus = 'queued' | 'downloading' | 'paused' | 'completed' | 'cancelled' | 'error'

export interface DownloadItem {
  id: number
  url: string
  filename: string
  destination: string
  platform: string
  title: string
  status: DownloadStatus
  totalBytes: number
  receivedBytes: number
  error: string
  songId: number | null
  createdAt: number
  completedAt: number | null
}

export type ExternalType = 'track' | 'album' | 'playlist' | 'artist' | 'video' | 'channel' | 'unknown'

export interface ExternalTrack {
  title: string
  artist: string
  album: string
  duration: number
  artworkUrl: string | null
  externalId: string
  externalUrl: string
  streamOnly: boolean
}

export interface ExternalContent {
  platform: string
  type: ExternalType
  url: string
  title: string
  description: string
  artworkUrl: string | null
  authorName: string
  tracks: ExternalTrack[]
  importable: boolean
  playable: boolean
  downloadable: boolean
  notes: string
}

export interface PlatformCapabilities {
  auth: boolean
  metadata: boolean
  search: boolean
  playlists: boolean
  playbackHandoff: boolean
  playback: boolean
  downloads: boolean
}

export type PlatformConnectionState = 'connected' | 'disconnected' | 'needs-config' | 'expired' | 'error' | 'link-only'

export interface PlatformAccountInfo {
  displayName: string
  email: string
  avatarUrl: string | null
  plan?: string
}

export interface PlatformStatus {
  id: string
  name: string
  description: string
  capabilities: PlatformCapabilities
  configured: boolean
  connected: boolean
  state: PlatformConnectionState
  account: PlatformAccountInfo | null
  requiredEnv: string[]
  notes: string
  connectedAt: number | null
}

export interface LyricsFetchResult {
  fetched: boolean
  song: Song | null
  message: string
}

export interface SyncStatus {
  enabled: boolean
  state: 'disabled' | 'idle' | 'syncing' | 'synced' | 'offline' | 'error'
  lastSyncAt: number | null
  message: string
}

export interface AppSettings {
  theme: 'midnight' | 'violet' | 'ocean' | 'ember'
  accent: string
  animations: boolean
  reducedMotion: 'system' | 'on' | 'off'
  /** Crossfade length in seconds; 0 means crossfade is off (default). Only 0, 2, 3, 5, 8, 10 are valid. */
  crossfade: number
  gapless: boolean
  /** Recently saved queues, newest first. */
  recentQueues: Array<{ playlistId: number; name: string; songIds: number[]; at: number }>
  volume: number
  /** True when playback is muted. Saved with the volume so it survives a restart. */
  muted: boolean
  eqEnabled: boolean
  eqBands: number[]
  eqPreset: string
  customEqPresets: Record<string, number[]>
  libraryFolders: string[]
  autoScanFolders: boolean
  autoScanOnStartup: boolean
  downloadDir: string
  minimizeToTray: boolean
  closeToTray: boolean
  startMinimized: boolean
  launchOnStartup: boolean
  miniAlwaysOnTop: boolean
  resumePlayback: boolean
  lastTrackId: number | null
  lastPosition: number
  globalShortcuts: boolean
  syncEnabled: boolean
  syncServerUrl: string
  showVisualizer: boolean
  visualizerStyle: 'bars' | 'wave' | 'circular' | 'spectrum' | 'mirror' | 'particles'
  /** Output device id for playback. "default" uses the system output. */
  audioOutput: string
  /** User overrides for the in-app keyboard shortcuts (id → key combination). */
  shortcuts: Record<string, string>
  /** Show the remaining time instead of the duration in the player bar and Now Playing. */
  showRemainingTime: boolean
  /** Folder where Auralis writes backup files. */
  backupDir: string
  /** Also copy local music files into a backup. Off by default. */
  backupIncludeMusic: boolean
  autoFetchLyrics: boolean
  autoCheckUpdates: boolean
  activeProfileId: number | null
}

export interface UpdateStatus {
  currentVersion: string
  latestVersion: string | null
  available: boolean
  url: string | null
  notes: string
  publishedAt: string | null
  checkedAt: number
  error: string | null
}

export interface AppInfo {
  name: string
  version: string
  platform: string
  dataDir: string
  coversDir: string
  downloadsDir: string
  savedPlaylistsDir: string
  isDev: boolean
}

export interface ImportResult {
  added: number
  updated: number
  skipped: number
  errors: string[]
}

export interface LibraryScanProgress {
  phase: 'discovering' | 'importing' | 'done'
  folder: string
  found: number
  processed: number
  added: number
  updated: number
  skipped: number
  errors: number
}

export interface MiniPlayerState {
  song: Song | null
  isPlaying: boolean
  currentTime: number
  duration: number
  shuffle: boolean
  repeat: 'off' | 'one' | 'all'
  volume: number
  muted: boolean
  favorite: boolean
}

export type PlayerCommand =
  | { type: 'toggle' }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'seek'; time: number }
  | { type: 'volume'; value: number }
  | { type: 'shuffle' }
  | { type: 'repeat' }
  | { type: 'favorite' }
  | { type: 'open-main' }

export interface DownloadStartOptions {
  url: string
  filename?: string
  title?: string
  platform?: string
}

export interface SyncSnapshot {
  version: number
  updatedAt: number
  settings: {
    theme: AppSettings['theme']
    accent: string
    animations: boolean
    volume: number
    eqEnabled: boolean
    eqBands: number[]
    eqPreset: string
    customEqPresets: Record<string, number[]>
    visualizerStyle: AppSettings['visualizerStyle']
    updatedAt: number
  }
  playlists: SyncPlaylist[]
  favorites: SyncFavorite[]
  history: SyncHistory[]
  metadataOverrides: SyncOverride[]
  deletedPlaylists: Array<{ syncId: string; deletedAt: number }>
}

export interface SyncPlaylist {
  syncId: string
  name: string
  description: string
  coverUrl: string | null
  platform: string | null
  externalUrl: string | null
  createdAt: number
  updatedAt: number
  tracks: Array<{ key: string; position: number }>
}

export interface SyncFavorite {
  key: string
  favorite: boolean
  updatedAt: number
}

export interface SyncHistory {
  id: string
  key: string
  playedAt: number
  durationPlayed: number
}

export interface SyncOverride {
  key: string
  fields: SongPatch
  updatedAt: number
}

export interface SyncCredentials {
  email: string
  token: string
  serverUrl: string
}
