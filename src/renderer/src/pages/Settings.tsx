import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ArchiveRestore,
  Cloud,
  Database,
  Download,
  FolderOpen,
  HardDrive,
  Headphones,
  Info,
  Keyboard,
  Music2,
  Palette,
  PictureInPicture2,
  PlayCircle,
  Plug,
  RefreshCw,
  Rocket,
  RotateCcw,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import type { AppSettings } from '@shared/types'
import { CROSSFADE_OPTIONS } from '@shared/crossfade'
import {
  DEFAULT_OUTPUT_DEVICE,
  VISUALIZER_STYLES,
  normalizeOutputDevices,
  outputDeviceLabel,
  resolveOutputDevice,
  type OutputDevice
} from '@shared/player-extra'
import { SHORTCUTS as SHORTCUT_DEFS, comboKey, comboLabel, effectiveShortcuts, eventToCombo } from '@shared/shortcuts'
import { useSettings } from '../store/settings'
import { useAppInfo, useSync, useUpdate } from '../store/features'
import { useUI } from '../store/ui'
import { usePlayer } from '../store/player'
import { engine } from '../lib/audio'
import { PageHeader } from '../components/Page'
import { EqualizerPanel } from '../components/Equalizer'
import { BackupRestoreSection } from '../components/BackupRestore'
import { Logo } from '../components/Logo'
import { cn, formatDateTime } from '../lib/utils'

type SectionId = 'appearance' | 'playback' | 'audio' | 'library' | 'downloads' | 'system' | 'mini' | 'sync' | 'data' | 'backup' | 'shortcuts' | 'about'

const SECTIONS: Array<{ id: SectionId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'playback', label: 'Playback', icon: PlayCircle },
  { id: 'audio', label: 'Audio & Equalizer', icon: SlidersHorizontal },
  { id: 'library', label: 'Music Library', icon: HardDrive },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'system', label: 'Startup & System', icon: SettingsIcon },
  { id: 'mini', label: 'Mini Player', icon: PictureInPicture2 },
  { id: 'sync', label: 'Cloud Sync', icon: Cloud },
  { id: 'data', label: 'Data Management', icon: Database },
  { id: 'backup', label: 'Backup & Restore', icon: ArchiveRestore },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', icon: Keyboard },
  { id: 'about', label: 'About Auralis', icon: Info }
]

function Toggle({ checked, onChange, title, description }: { checked: boolean; onChange: (v: boolean) => void; title: string; description?: string }): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3.5">
      <div className="min-w-0">
        <p className="text-[13.5px] font-medium text-white/90">{title}</p>
        {description && <p className="mt-0.5 text-xs leading-relaxed text-white/65">{description}</p>}
      </div>
      <button
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={() => onChange(!checked)}
        className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200', checked ? 'accent-gradient shadow-glow-sm' : 'bg-white/10')}
      >
        <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-200', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
    </div>
  )
}

function Card({ title, description, children }: { title: string; description?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="glass mb-4 p-5">
      <h2 className="font-display text-[17px] font-semibold text-white">{title}</h2>
      {description && <p className="mt-1 text-xs leading-relaxed text-white/65">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

const THEMES: Array<{ id: AppSettings['theme']; label: string; gradient: string }> = [
  { id: 'midnight', label: 'Midnight', gradient: 'linear-gradient(135deg, #1a1040, #0b0720 55%, #1e1b4b)' },
  { id: 'violet', label: 'Violet Dusk', gradient: 'linear-gradient(135deg, #2a0f3f, #12061f 55%, #4a1d6e)' },
  { id: 'ocean', label: 'Deep Ocean', gradient: 'linear-gradient(135deg, #082f49, #04101f 55%, #0c4a6e)' },
  { id: 'ember', label: 'Ember', gradient: 'linear-gradient(135deg, #3b0d16, #12060a 55%, #7c2d12)' }
]

const ACCENTS = ['#8b5cf6', '#6366f1', '#3b82f6', '#06b6d4', '#14b8a6', '#10b981', '#ec4899', '#f43f5e', '#f97316', '#eab308']

function AppearanceSection(): React.JSX.Element {
  const s = useSettings((st) => st.settings)!
  const update = useSettings((st) => st.update)
  return (
    <>
      <Card title="Theme" description="Choose the mood of the interface. Every theme keeps the dark, glassy look with deep purple and blue tones.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {THEMES.map((t) => (
            <button
              key={t.id}
              aria-pressed={s.theme === t.id}
              onClick={() => void update({ theme: t.id })}
              className={cn('group overflow-hidden rounded-2xl border text-left transition-all duration-200', s.theme === t.id ? 'border-[color:var(--accent)] shadow-glow-sm' : 'border-white/10 hover:border-white/25')}
            >
              <div className="h-16 w-full" style={{ background: t.gradient }}>
                <div className="flex h-full items-end gap-1 p-3">
                  {[0.4, 0.8, 0.55, 1, 0.65].map((h, i) => (
                    <span key={i} className="w-1 rounded-full bg-white/70" style={{ height: `${h * 26}px`, opacity: s.theme === t.id ? 0.9 : 0.45 }} />
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between px-3 py-2">
                <span className="text-xs font-semibold text-white/85">{t.label}</span>
                {s.theme === t.id && <span className="h-2 w-2 rounded-full bg-[color:var(--accent)] shadow-[0_0_8px_var(--accent-glow)]" />}
              </div>
            </button>
          ))}
        </div>
      </Card>

      <Card title="Accent colour" description="Used for highlights, glows, active states and the play button.">
        <div className="flex flex-wrap items-center gap-2.5">
          {ACCENTS.map((c) => (
            <button
              key={c}
              aria-label={`Accent colour ${c}`}
              aria-pressed={s.accent.toLowerCase() === c}
              onClick={() => void update({ accent: c })}
              className={cn('h-9 w-9 rounded-full transition-transform duration-150 hover:scale-110', s.accent.toLowerCase() === c ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0b0720]' : '')}
              style={{ background: c, boxShadow: `0 0 16px ${c}66` }}
              title={c}
            />
          ))}
          <label className="ml-1 flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-white/60 hover:border-white/20">
            <input type="color" aria-label="Custom accent colour" value={s.accent} onChange={(e) => void update({ accent: e.target.value })} className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0" />
            Custom {s.accent}
          </label>
        </div>
      </Card>

      <Card title="Motion & accessibility" description="Animations are smooth by default and automatically respect your Windows reduced-motion setting.">
        <div className="space-y-2.5">
          <Toggle checked={s.animations} onChange={(v) => void update({ animations: v })} title="Interface animations" description="Transitions, hover effects and the animated intro." />
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3.5">
            <div>
              <p className="text-[13.5px] font-medium text-white/90">Reduced motion</p>
              <p className="mt-0.5 text-xs text-white/65">Follow Windows, force animations off, or allow them always.</p>
            </div>
            <select className="input !w-40 !py-2" aria-label="Reduced motion" value={s.reducedMotion} onChange={(e) => void update({ reducedMotion: e.target.value as AppSettings['reducedMotion'] })}>
              <option value="system" className="bg-[#140f2c]">Follow Windows</option>
              <option value="on" className="bg-[#140f2c]">Always reduce</option>
              <option value="off" className="bg-[#140f2c]">Never reduce</option>
            </select>
          </div>
        </div>
      </Card>
    </>
  )
}

function PlaybackSection(): React.JSX.Element {
  const s = useSettings((st) => st.settings)!
  const update = useSettings((st) => st.update)
  return (
    <>
      <Card title="Playback behaviour">
        <div className="space-y-2.5">
          <Toggle checked={s.gapless} onChange={(v) => void update({ gapless: v })} title="Gapless preloading" description="Preloads the next track in the queue so the gap between songs is as small as the engine allows." />
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3.5">
            <div>
              <p className="text-[13.5px] font-medium text-white/90">Crossfade</p>
              <p className="mt-0.5 text-xs text-white/65">Smoothly fades one track into the next near the end of the song. Off by default. Very short tracks are not faded.</p>
            </div>
            <select
              className="input !w-40 !py-2"
              aria-label="Crossfade duration"
              value={String(s.crossfade)}
              onChange={(e) => void update({ crossfade: Number(e.target.value) })}
            >
              {CROSSFADE_OPTIONS.map((sec) => (
                <option key={sec} value={String(sec)} className="bg-[#140f2c]">
                  {sec === 0 ? 'Off' : `${sec} seconds`}
                </option>
              ))}
            </select>
          </div>
          <Toggle checked={s.resumePlayback} onChange={(v) => void update({ resumePlayback: v })} title="Remember playback position" description="Reopens your last song at the exact position when you start Auralis again." />
          <Toggle checked={s.showVisualizer} onChange={(v) => void update({ showVisualizer: v })} title="Show visualiser in Now Playing" description="The canvas reacts to the actual audio output through a Web Audio analyser. Press V to toggle it." />
          <Toggle checked={s.showRemainingTime} onChange={(v) => void update({ showRemainingTime: v })} title="Show remaining time" description="Show the time left in the player bar and Now Playing instead of the total duration." />
          <Toggle checked={s.autoFetchLyrics} onChange={(v) => void update({ autoFetchLyrics: v })} title="Fetch lyrics automatically" description="When a local song has no embedded lyrics, Auralis looks up synced lyrics on LRCLIB (free, no account) and saves them." />
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3.5">
            <div>
              <p className="text-[13.5px] font-medium text-white/90">Visualiser style</p>
              <p className="mt-0.5 text-xs text-white/65">Six styles, from classic bars to particles. Switch it live from Now Playing or with the V key.</p>
            </div>
            <select className="input !w-40 !py-2" aria-label="Visualiser style" value={s.visualizerStyle} onChange={(e) => void update({ visualizerStyle: e.target.value as AppSettings['visualizerStyle'] })}>
              {VISUALIZER_STYLES.map((v) => (
                <option key={v.id} value={v.id} className="bg-[#140f2c]">
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>
      <Card title="How playback works" description="Songs play directly from your disk with an HTML5 audio engine routed through Web Audio for the equaliser and visualiser.">
        <ul className="list-inside list-disc space-y-1.5 text-xs leading-relaxed text-white/65">
          <li>MP3, WAV, FLAC, AAC, M4A, OGG and OPUS are supported when the codec is available in Chromium.</li>
          <li>Seeking streams the file with HTTP range requests, so large FLAC files start instantly.</li>
          <li>Volume, shuffle, repeat and the queue are all remembered while the app is open; volume, crossfade, position and recent queues persist across restarts.</li>
          <li>Crossfade uses a second audio element and an equal-power fade curve, so the equaliser and visualiser keep working during the fade. Skipping, pausing or playing something new cancels a fade cleanly.</li>
          <li>Online (stream-only) tracks open on their original platform instead of playing inside Auralis.</li>
        </ul>
      </Card>
    </>
  )
}

function AudioOutputCard(): React.JSX.Element {
  const s = useSettings((st) => st.settings)!
  const toast = useUI((st) => st.toast)
  const outputDevice = usePlayer((st) => st.outputDevice)
  const [supported, setSupported] = useState(true)
  const [devices, setDevices] = useState<OutputDevice[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = async (): Promise<OutputDevice[]> => {
    const ok = engine.canSelectOutput()
    setSupported(ok)
    const list = ok ? normalizeOutputDevices(await engine.listOutputs()) : []
    setDevices(list)
    setLoading(false)
    return list
  }

  useEffect(() => {
    void refresh()
    const md = navigator.mediaDevices
    if (!md?.addEventListener) return
    const onChange = (): void => {
      void refresh()
    }
    md.addEventListener('devicechange', onChange)
    return () => md.removeEventListener('devicechange', onChange)
  }, [])

  const current = resolveOutputDevice(s.audioOutput, devices)

  const select = async (id: string): Promise<void> => {
    const ok = await usePlayer.getState().setOutputDevice(id)
    if (ok) {
      toast('Audio output: ' + outputDeviceLabel(id, devices) + '.', 'success')
    } else {
      const list = await refresh()
      toast('That audio output device is not available. Using ' + outputDeviceLabel(resolveOutputDevice(id, list), list) + '.', 'error')
    }
  }

  return (
    <Card title="Audio output" description="Choose where music plays. Output selection depends on the Chromium build and on Windows audio permissions.">
      {!supported ? (
        <p className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-4 py-3 text-xs leading-relaxed text-white/65">
          This build does not support choosing an audio output device. Audio always plays on the system default device.
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3.5">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[13.5px] font-medium text-white/90">
              <Headphones className="h-4 w-4 text-[color:var(--accent)]" /> Output device
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-white/65">
              {loading ? 'Looking for output devices…' : devices.length ? devices.length + 1 + ' choices. The active device is marked in the player bar.' : 'No other output devices were found. Audio uses the system default device.'}
              {s.audioOutput !== current ? ' The saved device is not connected, so the system default is used.' : ''}
            </p>
          </div>
          <select className="input !w-56 !py-2" aria-label="Audio output device" value={current} onChange={(e) => void select(e.target.value)}>
            <option value={DEFAULT_OUTPUT_DEVICE} className="bg-[#140f2c]">{outputDeviceLabel(DEFAULT_OUTPUT_DEVICE, devices)}</option>
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId} className="bg-[#140f2c]">
                {d.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-white/60">
        Player output: {outputDeviceLabel(outputDevice, devices)}. Windows can hide device names until Auralis may use audio devices; unnamed devices get numbered names.
      </p>
    </Card>
  )
}

function LibrarySection(): React.JSX.Element {
  const s = useSettings((st) => st.settings)!
  const update = useSettings((st) => st.update)
  const toast = useUI((st) => st.toast)
  const [busy, setBusy] = useState(false)

  const addFolder = async (): Promise<void> => {
    setBusy(true)
    try {
      const res = await window.auralis.library.addFolder()
      if (res) {
        await useSettings.getState().load()
        toast(`Folder added · ${res.result.added} new tracks imported.`, 'success')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Card title="Music library folders" description="Folders are scanned for audio files and watched for new music while Auralis runs.">
        <div className="space-y-2">
          {s.libraryFolders.length === 0 && <p className="rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-xs text-white/65">No folders added yet.</p>}
          {s.libraryFolders.map((folder) => (
            <div key={folder} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3.5 py-2.5">
              <FolderOpen className="h-4 w-4 shrink-0 text-[color:var(--accent)]" />
              <span className="selectable min-w-0 flex-1 truncate text-xs text-white/75" title={folder}>{folder}</span>
              <button className="icon-btn h-7 w-7 hover:!text-rose-300" title="Remove folder" aria-label={`Remove ${folder} from library folders`} onClick={async () => {
                await window.auralis.library.removeFolder(folder)
                await useSettings.getState().load()
              }}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-primary !py-2 !text-xs" onClick={() => void addFolder()} disabled={busy}>
            <FolderOpen className="h-3.5 w-3.5" /> {busy ? 'Importing…' : 'Add folder'}
          </button>
          <button
            className="btn-ghost !py-2 !text-xs"
            onClick={async () => {
              setBusy(true)
              try {
                const res = await window.auralis.library.importFiles()
                if (res) toast(res.added ? `Imported ${res.added} tracks.` : 'No new tracks were added.', res.added ? 'success' : 'info')
              } finally {
                setBusy(false)
              }
            }}
          >
            <Upload className="h-3.5 w-3.5" /> Import files
          </button>
          <button
            className="btn-ghost !py-2 !text-xs"
            onClick={async () => {
              setBusy(true)
              try {
                const res = await window.auralis.library.scanFolders()
                toast(res.added ? `Scan complete · ${res.added} new tracks.` : 'Scan complete · up to date.', res.added ? 'success' : 'info')
              } finally {
                setBusy(false)
              }
            }}
            disabled={busy || !s.libraryFolders.length}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} /> Scan all folders
          </button>
        </div>
      </Card>
      <Card title="Automatic scanning">
        <div className="space-y-2.5">
          <Toggle checked={s.autoScanFolders} onChange={(v) => void update({ autoScanFolders: v })} title="Watch folders for new music" description="New audio files dropped into your library folders are imported automatically." />
          <Toggle checked={s.autoScanOnStartup} onChange={(v) => void update({ autoScanOnStartup: v })} title="Scan library folders at startup" description="Picks up files added while Auralis was closed." />
        </div>
      </Card>
      <Card title="Metadata & files" description="Auralis reads tags and embedded artwork with music-metadata. Edits in the metadata editor are stored in the library database — original files are only changed if you explicitly confirm deletion.">
        <p className="text-xs text-white/65">To change a cover or tags, right-click any song → Edit metadata. You can also replace artwork without touching the audio file.</p>
      </Card>
    </>
  )
}

function DownloadsSection(): React.JSX.Element {
  const s = useSettings((st) => st.settings)!
  const toast = useUI((st) => st.toast)
  return (
    <>
      <Card title="Download destination" description="Completed downloads are saved here and imported into your music library automatically.">
        <div className="flex flex-wrap items-center gap-2">
          <div className="selectable min-w-0 flex-1 truncate rounded-xl border border-white/[0.07] bg-black/20 px-3.5 py-2.5 font-mono text-xs text-white/70">{s.downloadDir}</div>
          <button
            className="btn-ghost !py-2 !text-xs"
            onClick={async () => {
              const dir = await window.auralis.downloads.chooseDir()
              if (dir) {
                await useSettings.getState().load()
                toast('Download folder updated.', 'success')
              }
            }}
          >
            <FolderOpen className="h-3.5 w-3.5" /> Change folder
          </button>
          <button className="btn-ghost !py-2 !text-xs" onClick={() => void window.auralis.app.openPath(s.downloadDir)}>
            Open
          </button>
        </div>
      </Card>
      <Card title="What can be downloaded" description="Auralis only downloads audio files you are allowed to save.">
        <ul className="list-inside list-disc space-y-1.5 text-xs leading-relaxed text-white/65">
          <li>Direct links to audio files (for example <code className="rounded bg-black/30 px-1">https://example.com/song.mp3</code>).</li>
          <li>Sources that officially offer downloadable audio and do not require bypassing protection.</li>
          <li>Spotify, YouTube Music, SoundCloud, Apple Music and Audiomack links are rejected. Use each platform’s official offline feature instead.</li>
          <li>Pause and resume use HTTP range requests when the server supports them.</li>
        </ul>
      </Card>
    </>
  )
}

function SystemSection(): React.JSX.Element {
  const s = useSettings((st) => st.settings)!
  const update = useSettings((st) => st.update)
  return (
    <>
      <Card title="Startup">
        <div className="space-y-2.5">
          <Toggle checked={s.launchOnStartup} onChange={(v) => void update({ launchOnStartup: v })} title="Launch Auralis when Windows starts" description="Starts with your user session." />
          <Toggle checked={s.startMinimized} onChange={(v) => void update({ startMinimized: v })} title="Start minimised to the tray" description="Auralis starts quietly in the notification area." />
        </div>
      </Card>
      <Card title="Window & tray">
        <div className="space-y-2.5">
          <Toggle checked={s.closeToTray} onChange={(v) => void update({ closeToTray: v })} title="Keep playing in the tray when I close the window" description="Closing the window hides it. Use the tray icon to reopen or quit." />
          <Toggle checked={s.minimizeToTray} onChange={(v) => void update({ minimizeToTray: v })} title="Minimise to tray instead of the taskbar" description="Background playback continues while the window is hidden." />
        </div>
      </Card>
      <Card title="Media keys & global shortcuts" description="Media keys work anywhere on Windows: play/pause, next, previous, stop. They control Auralis even when another app is focused.">
        <Toggle checked={s.globalShortcuts} onChange={(v) => void update({ globalShortcuts: v })} title="Enable global media keys" description="Register MediaPlayPause, MediaNextTrack, MediaPreviousTrack and MediaStop system-wide." />
      </Card>
    </>
  )
}

function MiniSection(): React.JSX.Element {
  const s = useSettings((st) => st.settings)!
  const update = useSettings((st) => st.update)
  return (
    <Card title="Mini player" description="A compact floating window with artwork, track info and controls. It stays in sync with the main window.">
      <div className="space-y-2.5">
        <Toggle checked={s.miniAlwaysOnTop} onChange={(v) => void update({ miniAlwaysOnTop: v })} title="Always on top" description="Keep the mini player above other windows. You can toggle the pin inside the mini player too." />
        <button className="btn-primary !py-2 !text-xs" onClick={() => window.auralis.mini.open()}>
          <PictureInPicture2 className="h-3.5 w-3.5" /> Open mini player
        </button>
      </div>
    </Card>
  )
}

function SyncSection(): React.JSX.Element {
  const s = useSettings((st) => st.settings)!
  const status = useSync((st) => st.status)
  const toast = useUI((st) => st.toast)
  const [serverUrl, setServerUrl] = useState(s.syncServerUrl)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => setServerUrl(s.syncServerUrl), [s.syncServerUrl])

  const enable = async (): Promise<void> => {
    setError('')
    setBusy(true)
    try {
      const st = await window.auralis.sync.enable(password)
      useSync.setState({ status: st })
      if (st.state === 'synced') toast('Cloud sync is on and up to date.', 'success')
      else if (st.state === 'offline' || st.state === 'error') setError(st.message)
      setPassword('')
    } catch (err) {
      setError((err as Error).message || 'Could not enable sync.')
    } finally {
      setBusy(false)
    }
  }

  const color =
    status.state === 'synced' ? 'text-emerald-300 border-emerald-400/25 bg-emerald-400/10' : status.state === 'syncing' ? 'text-sky-300 border-sky-400/25 bg-sky-400/10' : status.state === 'offline' || status.state === 'error' ? 'text-amber-200 border-amber-400/25 bg-amber-400/10' : 'text-white/65 border-white/10 bg-white/[0.04]'

  return (
    <>
      <Card title="Cloud sync" description="Sync playlists, favourites, listening history, playback preferences and theme across devices. Local music files are never uploaded.">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <span className={cn('rounded-full border px-3 py-1 text-[11px] font-semibold capitalize', color)}>{status.state === 'disabled' ? 'Off' : status.state}</span>
          <span className="text-xs text-white/65">{status.message}</span>
          {status.lastSyncAt && <span className="text-[11px] text-white/60">Last sync: {formatDateTime(status.lastSyncAt)}</span>}
        </div>

        <div className="space-y-3">
          <div>
            <label className="label" htmlFor="sync-server-url">Sync server URL</label>
            <div className="flex gap-2">
              <input id="sync-server-url" className="input" type="url" value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} placeholder="http://127.0.0.1:8787" spellCheck={false} />
              <button
                className="btn-ghost shrink-0"
                disabled={!serverUrl.trim() || serverUrl.trim() === s.syncServerUrl}
                onClick={async () => {
                  await window.auralis.sync.updateServerUrl(serverUrl.trim())
                  await useSettings.getState().load()
                  await useSync.getState().refresh()
                  toast('Sync server URL saved. Enter your password to enable sync.', 'info')
                }}
              >
                Save URL
              </button>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-white/60">
              The repository includes a self-hosted sync server: run <code className="rounded bg-black/30 px-1">npm run sync-server</code> (default <code className="rounded bg-black/30 px-1">http://127.0.0.1:8787</code>). For sync between PCs, host that server somewhere both PCs can reach and enter its URL here.
            </p>
          </div>

          {!s.syncEnabled ? (
            <div>
              <label className="label" htmlFor="sync-password">Confirm your account password to turn on sync</label>
              <div className="flex gap-2">
                <input id="sync-password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your Auralis account password" autoComplete="current-password" />
                <button className="btn-primary shrink-0" onClick={() => void enable()} disabled={!password || busy}>
                  <Cloud className="h-4 w-4" /> {busy ? 'Connecting…' : 'Enable sync'}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-white/60">Sign in to your profile first. The password is sent only to your sync server to create or open the matching sync account, and is never stored.</p>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                className="btn-primary !py-2 !text-xs"
                disabled={status.state === 'syncing'}
                onClick={async () => {
                  const st = await window.auralis.sync.run()
                  useSync.setState({ status: st })
                  toast(st.state === 'synced' ? 'Sync complete.' : st.message, st.state === 'synced' ? 'success' : 'error')
                }}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', status.state === 'syncing' && 'animate-spin')} /> Sync now
              </button>
              <button
                className="btn-ghost !py-2 !text-xs"
                onClick={async () => {
                  await window.auralis.sync.disable()
                  await useSync.getState().refresh()
                  toast('Cloud sync turned off.', 'info')
                }}
              >
                Turn off sync
              </button>
            </div>
          )}

          {error && <p role="alert" className="rounded-xl border border-amber-400/25 bg-amber-400/[0.07] px-3.5 py-2.5 text-xs text-amber-100/90">{error}</p>}
        </div>
      </Card>

      <Card title="What syncs — and how conflicts are handled">
        <ul className="list-inside list-disc space-y-1.5 text-xs leading-relaxed text-white/65">
          <li>Playlists (names, descriptions, artwork links, track order), favourites, listening history, metadata edits, equaliser presets, theme and playback preferences.</li>
          <li>Your audio files stay on this device. Only small JSON records are sent to the sync server.</li>
          <li>Conflicts: playlists and favourites use last-write-wins by timestamp; history is merged as a union; deleted playlists leave a tombstone so deletions propagate.</li>
          <li>Sync status appears in Settings and in the sidebar sync badge. Turn sync off at any time — local data is untouched.</li>
        </ul>
      </Card>
      <div className="flex items-center justify-between rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
        <p className="text-xs text-white/65">Connected music platforms are managed separately.</p>
        <button className="btn-ghost !py-1.5 !text-xs" onClick={() => useUI.getState().navigate('platforms')}>
          <Plug className="h-3.5 w-3.5" /> Connected Platforms
        </button>
      </div>
      <p className="mt-3 text-[11px] text-white/60">Server URL setting: {s.syncServerUrl}</p>
    </>
  )
}

function DataSection(): React.JSX.Element {
  const info = useAppInfo((st) => st.info)
  const toast = useUI((st) => st.toast)
  const update = useSettings((st) => st.update)

  return (
    <>
      <Card title="Storage locations" description="Everything Auralis stores lives in these folders on your PC.">
        <div className="space-y-2">
          {[
            { label: 'Application data & library database', path: info?.dataDir },
            { label: 'Cached cover artwork', path: info?.coversDir },
            { label: 'Downloads', path: info?.downloadsDir }
          ].map((row) => (
            <div key={row.label} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3.5 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-white/80">{row.label}</p>
                <p className="selectable mt-0.5 truncate font-mono text-[11px] text-white/65">{row.path || '—'}</p>
              </div>
              <button className="btn-ghost !px-3 !py-1.5 !text-[11px]" onClick={() => row.path && void window.auralis.app.openPath(row.path)}>
                <FolderOpen className="h-3.5 w-3.5" /> Open
              </button>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Maintenance">
        <div className="flex flex-wrap gap-2">
          <button
            className="btn-ghost !py-2 !text-xs"
            onClick={() =>
              useUI.getState().openConfirm({
                title: 'Clear listening history?',
                message: 'Removes every play from your history and resets play counts.',
                confirmLabel: 'Clear history',
                danger: true,
                onConfirm: async () => {
                  await window.auralis.history.clear()
                  toast('Listening history cleared.', 'success')
                }
              })
            }
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear listening history
          </button>
          <button
            className="btn-ghost !py-2 !text-xs"
            onClick={() =>
              useUI.getState().openConfirm({
                title: 'Reset preferences?',
                message: 'Theme, accent colour, animations, equaliser, playback and system preferences return to defaults. Your music, playlists and account are not changed.',
                confirmLabel: 'Reset preferences',
                onConfirm: async () => {
                  await update({
                    theme: 'midnight',
                    accent: '#8b5cf6',
                    animations: true,
                    reducedMotion: 'system',
                    crossfade: 0,
                    gapless: true,
                    resumePlayback: true,
                    showVisualizer: true,
                    visualizerStyle: 'bars',
                    showRemainingTime: false,
                    audioOutput: 'default',
                    shortcuts: {},
                    muted: false,
                    eqEnabled: false,
                    eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                    eqPreset: 'Flat',
                    customEqPresets: {},
                    volume: 0.8,
                    autoScanFolders: true,
                    autoScanOnStartup: true,
                    closeToTray: false,
                    startMinimized: false,
                    launchOnStartup: false,
                    miniAlwaysOnTop: true,
                    globalShortcuts: true,
                    autoFetchLyrics: true,
                    autoCheckUpdates: true
                  })
                  const fresh = useSettings.getState().settings
                  if (fresh) {
                    usePlayer.setState({ volume: fresh.volume, muted: !!fresh.muted })
                    engine.setVolume(fresh.volume, !!fresh.muted)
                    void usePlayer.getState().setOutputDevice('default')
                  }
                  toast('Preferences reset to defaults.', 'success')
                }
              })
            }
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset preferences
          </button>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-white/60">Use Backup &amp; Restore to protect your library, playlists, settings and lyrics. Backups stay on your PC and music files are only copied when you ask for it.</p>
      </Card>
    </>
  )
}

function ShortcutsSection(): React.JSX.Element {
  const s = useSettings((st) => st.settings)!
  const update = useSettings((st) => st.update)
  const toast = useUI((st) => st.toast)
  const [recording, setRecording] = useState<string | null>(null)
  const map = useMemo(() => effectiveShortcuts(s.shortcuts), [s.shortcuts])

  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRecording(null)
        return
      }
      if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        void update({ shortcuts: { ...map, [recording]: '' } })
        setRecording(null)
        toast('Shortcut cleared.', 'info')
        return
      }
      const combo = eventToCombo(e)
      if (!combo) return
      const key = comboKey(combo)
      if (recording !== 'search' && key === comboKey('Ctrl+F')) {
        toast('Ctrl + F is kept for search.', 'error')
        return
      }
      const clash = SHORTCUT_DEFS.find((d) => d.id !== recording && map[d.id] && comboKey(map[d.id]) === key)
      if (clash) {
        toast('That combination is already used by “' + clash.label + '”.', 'error')
        return
      }
      void update({ shortcuts: { ...map, [recording]: combo } })
      setRecording(null)
      toast('Shortcut saved.', 'success')
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, map, update, toast])

  return (
    <>
      <Card
        title="Keyboard shortcuts"
        description="Click Change, then press the keys you want. Esc cancels. Backspace clears a shortcut. Shortcuts never fire while you type in a text field. Media keys are system-wide and stay in Startup & System."
      >
        <div className="mb-3 flex justify-end">
          <button className="btn-ghost !py-1.5 !text-xs" onClick={() => void update({ shortcuts: {} })} title="Restore every shortcut to its default keys">
            <RotateCcw className="h-3.5 w-3.5" /> Reset to defaults
          </button>
        </div>
        <div className="grid gap-1.5 md:grid-cols-2">
          {SHORTCUT_DEFS.map((def) => (
            <div key={def.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.025] px-3.5 py-2.5">
              <span className="text-xs text-white/65">{def.label}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                {recording === def.id ? (
                  <span className="rounded-lg border border-[color:var(--accent)] bg-[color:var(--accent-soft)] px-2 py-1 text-[11px] font-semibold text-white">Press keys…</span>
                ) : map[def.id] ? (
                  <kbd className="rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[11px] font-semibold text-white/70">{comboLabel(map[def.id])}</kbd>
                ) : (
                  <span className="text-[11px] text-white/60">Not set</span>
                )}
                <button
                  className="btn-ghost !px-2.5 !py-1 !text-[11px]"
                  onClick={() => setRecording(recording === def.id ? null : def.id)}
                  aria-label={`Change shortcut for ${def.label}`}
                >
                  {recording === def.id ? 'Cancel' : 'Change'}
                </button>
              </div>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.025] px-3.5 py-2.5">
            <span className="text-xs text-white/65">Close overlays and dialogs</span>
            <kbd className="shrink-0 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[11px] font-semibold text-white/70">Esc</kbd>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.025] px-3.5 py-2.5">
            <span className="text-xs text-white/65">Media keys (play/pause, next, previous, stop)</span>
            <kbd className="shrink-0 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[11px] font-semibold text-white/70">System-wide</kbd>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-white/60">
          Ctrl + F always opens search as a spare key. Press ? at any time to open the shortcut list. Full details are in docs/SHORTCUTS.md.
        </p>
      </Card>
    </>
  )
}

function UpdateCard(): React.JSX.Element {
  const settings = useSettings((st) => st.settings)!
  const update = useSettings((st) => st.update)
  const status = useUpdate((st) => st.status)
  const checking = useUpdate((st) => st.checking)
  const toast = useUI((st) => st.toast)

  const runCheck = async (): Promise<void> => {
    const res = await useUpdate.getState().check()
    if (!res) {
      toast('Could not check for updates.', 'error')
      return
    }
    if (res.error) toast(res.error, 'error')
    else if (res.available) toast(`Auralis ${res.latestVersion} is available.`, 'success')
    else toast('You are on the latest version.', 'info')
  }

  return (
    <section className="glass mb-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-display text-[17px] font-semibold text-white">
            <Rocket className="h-4 w-4 text-[color:var(--accent)]" /> Software updates
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-white/65">
            Auralis checks GitHub Releases for a newer version at startup and every 6 hours. It never installs anything without you.
          </p>
        </div>
        <button className="btn-primary !py-2 !text-xs" onClick={() => void runCheck()} disabled={checking}>
          <RefreshCw className={cn('h-3.5 w-3.5', checking && 'animate-spin')} /> {checking ? 'Checking…' : 'Check for updates'}
        </button>
      </div>

      <div className="mt-4 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-4 py-3.5">
        {status?.available ? (
          <div>
            <p className="text-[13.5px] font-semibold text-emerald-200">
              Version {status.latestVersion} is available — you have {status.currentVersion}.
            </p>
            {status.notes && (
              <p className="mt-2 max-h-28 overflow-y-auto whitespace-pre-line text-xs leading-relaxed text-white/65">{status.notes.slice(0, 800)}</p>
            )}
            <button
              className="btn-primary mt-3 !py-1.5 !text-xs"
              onClick={() => status.url && void window.auralis.app.openExternal(status.url)}
            >
              <Download className="h-3.5 w-3.5" /> Download update
            </button>
          </div>
        ) : status?.error ? (
          <p className="text-xs text-amber-200/85">Could not check for updates: {status.error}</p>
        ) : status ? (
          <p className="text-[13px] text-white/70">
            You are on the latest version <span className="font-semibold text-white">{status.currentVersion}</span>.
          </p>
        ) : (
          <p className="text-xs text-white/65">No update check has run yet. Click “Check for updates” to look now.</p>
        )}
        {status && (
          <p className="mt-1.5 text-[11px] text-white/60">Last checked {formatDateTime(status.checkedAt)}</p>
        )}
      </div>

      <div className="mt-3">
        <Toggle
          checked={settings.autoCheckUpdates}
          onChange={(v) => void update({ autoCheckUpdates: v })}
          title="Check for updates automatically"
          description="Checks once after startup and then every 6 hours. You get a notice when a new version is ready."
        />
      </div>
    </section>
  )
}

function AboutSection(): React.JSX.Element {
  const info = useAppInfo((st) => st.info)
  return (
    <>
    <UpdateCard />
    <div className="glass relative overflow-hidden p-7">
      <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-[radial-gradient(circle,rgba(var(--accent-rgb),0.4),transparent_65%)] blur-2xl" />
      <div className="relative flex flex-col items-start gap-5 sm:flex-row">
        <Logo size={88} className="drop-shadow-[0_0_35px_rgba(139,92,246,0.55)]" />
        <div className="min-w-0 flex-1">
          <h2 className="text-gradient font-display text-[28px] font-semibold tracking-wide">AURALIS</h2>
          <p className="mt-1 text-xs font-medium uppercase tracking-[0.2em] text-white/60">Version {info?.version || '1.2.0'} · Windows desktop</p>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/55">
            A premium desktop music player. Bring your local library, playlists, equaliser, visualiser, synced lyrics, downloads and connected platforms together in one calm, fast, beautiful place. Free forever — no subscription, no credits, no locked features.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-ghost !py-2 !text-xs" onClick={() => void window.auralis.app.openExternal('https://github.com/ecn2012/auralis')}>
              <Music2 className="h-3.5 w-3.5" /> GitHub repository
            </button>
            <button className="btn-ghost !py-2 !text-xs" onClick={() => void window.auralis.app.openExternal('https://github.com/ecn2012/auralis/blob/main/LICENSE')}>
              MIT License
            </button>
            <button className="btn-ghost !py-2 !text-xs" onClick={() => void window.auralis.app.openExternal('https://github.com/ecn2012/auralis/releases')}>
              <Download className="h-3.5 w-3.5" /> Releases
            </button>
            <button className="btn-ghost !py-2 !text-xs" onClick={() => void window.auralis.app.openExternal('https://github.com/ecn2012/auralis/tree/main/docs')}>
              Documentation
            </button>
          </div>
        </div>
      </div>
      <div className="relative mt-6 grid gap-2 text-xs text-white/65 sm:grid-cols-2">
        <p>Built with Electron, React, TypeScript, Tailwind CSS, Framer Motion and SQLite (sql.js).</p>
        <p>Metadata by music-metadata. Icons by Lucide. Audio powered by Chromium & Web Audio.</p>
        <p>Your music never leaves your PC unless you turn on cloud sync.</p>
        <p>© 2026 Auralis Contributors. Released under the MIT License.</p>
      </div>
      {info && (
        <p className="relative mt-4 selectable font-mono text-[10.5px] text-white/55">Data folder: {info.dataDir}</p>
      )}
    </div>
    </>
  )
}

export function SettingsPage(): React.JSX.Element {
  const [section, setSection] = useState<SectionId>('appearance')
  const loaded = useSettings((st) => st.loaded)

  useEffect(() => {
    void useAppInfo.getState().load()
    void useSync.getState().refresh()
  }, [])

  if (!loaded) return <div className="skeleton h-64 rounded-3xl" />

  return (
    <div>
      <PageHeader icon={SettingsIcon} title="Settings" subtitle="Shape Auralis around the way you listen. Everything is saved automatically." />
      <div className="flex flex-col gap-6 lg:flex-row">
        <nav className="flex shrink-0 flex-row flex-wrap gap-1 lg:w-[220px] lg:flex-col">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              aria-current={section === s.id ? 'page' : undefined}
              onClick={() => setSection(s.id)}
              className={cn(
                'flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-[13px] font-medium transition-all duration-200',
                section === s.id ? 'border border-white/10 bg-[color:var(--accent-soft)] text-white shadow-glow-sm' : 'border border-transparent text-white/65 hover:bg-white/[0.04] hover:text-white/85'
              )}
            >
              <s.icon className={cn('h-4 w-4', section === s.id ? 'text-[color:var(--accent)]' : '')} />
              {s.label}
            </button>
          ))}
        </nav>
        <motion.div key={section} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }} className="min-w-0 flex-1">
          {section === 'appearance' && <AppearanceSection />}
          {section === 'playback' && <PlaybackSection />}
          {section === 'audio' && (
            <>
              <AudioOutputCard />
              <Card title="Audio & Equalizer" description="A real 10-band equaliser built on Web Audio biquad filters. It shapes every local track you play.">
                <EqualizerPanel />
              </Card>
            </>
          )}
          {section === 'library' && <LibrarySection />}
          {section === 'downloads' && <DownloadsSection />}
          {section === 'system' && <SystemSection />}
          {section === 'mini' && <MiniSection />}
          {section === 'sync' && <SyncSection />}
          {section === 'data' && <DataSection />}
          {section === 'backup' && <BackupRestoreSection />}
          {section === 'shortcuts' && <ShortcutsSection />}
          {section === 'about' && <AboutSection />}
        </motion.div>
      </div>
    </div>
  )
}
