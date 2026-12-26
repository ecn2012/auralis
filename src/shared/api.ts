import type {
  BackupCreateOptions,
  BackupCreateResult,
  BackupDeleteResult,
  BackupInspection,
  BackupSummary,
  RestoreMode,
  RestorePreview,
  RestoreProgress,
  RestoreResult
} from './backup'
import type {
  Account,
  AppInfo,
  AppSettings,
  AuthResult,
  DownloadItem,
  DownloadStartOptions,
  DuplicateGroup,
  ExternalContent,
  ExternalTrack,
  HistoryEntry,
  ImportResult,
  FileTagWriteResult,
  LibraryScanProgress,
  ListeningStats,
  MissingMetadataRow,
  MiniPlayerState,
  PlayerCommand,
  PlatformStatus,
  Playlist,
  PlaylistFolder,
  PlaylistSortKey,
  PlaylistWithSongs,
  SessionInfo,
  Song,
  SongPatch,
  SyncStatus,
  UpdateStatus
} from './types'

export interface AuralisApi {
  app: {
    info(): Promise<AppInfo>
    minimize(): void
    toggleMaximize(): void
    close(): void
    isMaximized(): Promise<boolean>
    openExternal(url: string): Promise<void>
    openPath(path: string): Promise<string>
    showItemInFolder(path: string): void
    pathForFile(file: unknown): string
    onMaximizeChange(cb: (max: boolean) => void): () => void
    onNavigate(cb: (route: string) => void): () => void
  }
  settings: {
    get(): Promise<AppSettings>
    update(patch: Partial<AppSettings>): Promise<AppSettings>
  }
  backup: {
    list(): Promise<BackupSummary[]>
    chooseFolder(): Promise<string | null>
    chooseFile(): Promise<string | null>
    inspect(path: string): Promise<BackupInspection>
    preview(path: string, mode: RestoreMode): Promise<RestorePreview>
    create(options?: BackupCreateOptions): Promise<BackupCreateResult>
    restore(path: string, mode: RestoreMode): Promise<RestoreResult>
    remove(path: string): Promise<BackupDeleteResult>
    onProgress(cb: (progress: RestoreProgress) => void): () => void
  }
  library: {
    list(): Promise<Song[]>
    importFiles(paths?: string[]): Promise<ImportResult | null>
    importFolder(folder?: string): Promise<ImportResult | null>
    addFolder(folder?: string): Promise<{ folder: string; result: ImportResult } | null>
    removeFolder(folder: string): Promise<void>
    scanFolders(): Promise<ImportResult>
    cancelScan(): Promise<void>
    isScanning(): Promise<boolean>
    onScanProgress(cb: (progress: LibraryScanProgress) => void): () => void
    removeSong(id: number, deleteFile: boolean): Promise<{ ok: boolean; error?: string }>
    updateSong(id: number, patch: SongPatch): Promise<Song | null>
    setFavorite(id: number, favorite: boolean): Promise<void>
    setCover(songId: number): Promise<Song | null>
    findDuplicates(): Promise<DuplicateGroup[]>
    findMissingMetadata(): Promise<MissingMetadataRow[]>
    writeTagsToFile(songId: number, patch: SongPatch): Promise<FileTagWriteResult>
    onChanged(cb: () => void): () => void
  }
  playlists: {
    list(): Promise<PlaylistWithSongs[]>
    listSorted(folderId: number | null, key: PlaylistSortKey): Promise<Playlist[]>
    create(name: string, songIds?: number[]): Promise<PlaylistWithSongs>
    rename(id: number, name: string, description?: string): Promise<void>
    remove(id: number): Promise<void>
    duplicate(id: number): Promise<PlaylistWithSongs | null>
    addSongs(id: number, songIds: number[]): Promise<void>
    removeSong(id: number, songId: number): Promise<void>
    removeSongs(id: number, songIds: number[]): Promise<number>
    reorder(id: number, songIds: number[]): Promise<void>
    setCover(id: number): Promise<PlaylistWithSongs | null>
    folders(): Promise<PlaylistFolder[]>
    createFolder(name: string): Promise<PlaylistFolder>
    renameFolder(id: number, name: string): Promise<void>
    deleteFolder(id: number): Promise<void>
    moveToFolder(id: number, folderId: number | null): Promise<void>
    sort(folderId: number | null, key: PlaylistSortKey): Promise<void>
    setSortOrder(orderedIds: number[]): Promise<void>
    onChanged(cb: () => void): () => void
  }
  history: {
    list(limit?: number): Promise<HistoryEntry[]>
    record(songId: number, durationPlayed: number): Promise<void>
    stats(): Promise<ListeningStats>
    clear(): Promise<void>
  }
  lyrics: {
    importLrc(songId: number): Promise<Song | null>
    save(songId: number, text: string, synced: boolean): Promise<Song | null>
    fetch(songId: number, force?: boolean): Promise<Song | null>
  }
  updates: {
    check(): Promise<UpdateStatus>
    status(): Promise<UpdateStatus | null>
    onStatus(cb: (status: UpdateStatus) => void): () => void
  }
  auth: {
    register(input: { username: string; email: string; password: string; confirmPassword: string; remember: boolean }): Promise<AuthResult>
    login(input: { identifier: string; password: string; remember: boolean }): Promise<AuthResult>
    logout(): Promise<void>
    current(): Promise<Account | null>
    updateProfile(patch: { displayName?: string; bio?: string }): Promise<AuthResult>
    setAvatar(): Promise<AuthResult | null>
    changeUsername(username: string, password: string): Promise<AuthResult>
    changeEmail(email: string, password: string): Promise<AuthResult>
    changePassword(currentPassword: string, newPassword: string, confirmPassword: string): Promise<AuthResult>
    resetPassword(input: { identifier: string; recoveryCode: string; newPassword: string; confirmPassword: string }): Promise<AuthResult>
    deleteAccount(password: string): Promise<AuthResult>
    sessions(): Promise<SessionInfo[]>
    revokeSession(id: string): Promise<void>
  }
  platforms: {
    list(): Promise<PlatformStatus[]>
    connect(id: string): Promise<PlatformStatus>
    disconnect(id: string): Promise<void>
    resolveUrl(url: string): Promise<ExternalContent>
    search(platform: string, query: string): Promise<ExternalTrack[]>
    importContent(content: ExternalContent): Promise<{ songIds: number[]; playlistId: number | null }>
    onChanged(cb: () => void): () => void
  }
  downloads: {
    list(): Promise<DownloadItem[]>
    start(opts: DownloadStartOptions): Promise<{ ok: boolean; id?: number; error?: string }>
    pause(id: number): Promise<void>
    resume(id: number): Promise<void>
    cancel(id: number): Promise<void>
    remove(id: number): Promise<void>
    clearCompleted(): Promise<void>
    chooseDir(): Promise<string | null>
    onUpdate(cb: () => void): () => void
  }
  sync: {
    status(): Promise<SyncStatus>
    enable(password: string): Promise<SyncStatus>
    disable(): Promise<SyncStatus>
    run(): Promise<SyncStatus>
    updateServerUrl(url: string): Promise<SyncStatus>
    onStatus(cb: (status: SyncStatus) => void): () => void
    onApplied(cb: () => void): () => void
  }
  mini: {
    open(): void
    close(): void
    setAlwaysOnTop(value: boolean): void
    reportState(state: MiniPlayerState): void
    sendCommand(cmd: PlayerCommand): void
    onCommand(cb: (cmd: PlayerCommand) => void): () => void
    onState(cb: (state: MiniPlayerState) => void): () => void
  }
}
