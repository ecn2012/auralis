import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  Disc3,
  ExternalLink,
  FileText,
  FolderOpen,
  Heart,
  Import,
  ListPlus,
  ListX,
  Music2,
  Pencil,
  Play,
  PlaySquare,
  Plus,
  SkipForward,
  Trash2,
  User
} from 'lucide-react'
import { hasTimestamps } from '@shared/lrc'
import { SHORTCUTS, comboLabel, effectiveShortcuts } from '@shared/shortcuts'
import { useLibrary } from '../store/library'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { Artwork } from './Artwork'
import { Modal } from './Modal'
import { coverSrc, platformLabel, pluralize } from '../lib/utils'

// ---------------- Context menu ----------------

interface MenuItem {
  label: string
  icon: React.ComponentType<{ className?: string }>
  onClick: () => void
  danger?: boolean
  hidden?: boolean
  separatorBefore?: boolean
}

function ContextMenu(): React.JSX.Element {
  const menu = useUI((s) => s.contextMenu)
  const close = (): void => useUI.getState().openContextMenu(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!menu) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const entries = (): HTMLButtonElement[] => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
    // Move focus to the first item so the menu can be used from the keyboard.
    const timer = window.setTimeout(() => entries()[0]?.focus(), 0)
    const onDown = (e: MouseEvent): void => {
      if ((e.target as HTMLElement).closest('[data-context-menu]')) return
      close()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        close()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const list = entries()
        if (!list.length) return
        e.preventDefault()
        const at = list.indexOf(document.activeElement as HTMLButtonElement)
        const next = e.key === 'ArrowDown' ? (at + 1) % list.length : (at <= 0 ? list.length - 1 : at - 1)
        list[next].focus()
      } else if (e.key === 'Home' || e.key === 'End') {
        const list = entries()
        if (!list.length) return
        e.preventDefault()
        ;(e.key === 'Home' ? list[0] : list[list.length - 1]).focus()
      } else if (e.key === 'Tab') {
        close()
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
      if (previous && document.contains(previous)) previous.focus()
    }
  }, [menu])

  if (!menu) return <></>
  const { song, playlistId } = menu
  const player = usePlayer.getState()
  const ui = useUI.getState()
  const isLocal = song.source === 'local' && !!song.path

  const items: MenuItem[] = [
    { label: 'Play', icon: Play, onClick: () => player.playSong(song) },
    { label: 'Play next', icon: SkipForward, onClick: () => player.addToQueue(song, true) },
    { label: 'Add to queue', icon: ListPlus, onClick: () => player.addToQueue(song, false) },
    { label: 'Add to playlist…', icon: ListPlus, onClick: () => ui.openPlaylistPicker({ songIds: [song.id] }), separatorBefore: true },
    { label: 'New playlist from this song', icon: PlaySquare, onClick: () => ui.openPlaylistForm({ mode: 'create', songIds: [song.id] }) },
    { label: song.favorite ? 'Remove from favourites' : 'Add to favourites', icon: Heart, onClick: () => void window.auralis.library.setFavorite(song.id, !song.favorite), separatorBefore: true },
    { label: 'Edit metadata', icon: Pencil, onClick: () => ui.openMetadataEditor(song.id) },
    { label: 'Edit lyrics', icon: FileText, onClick: () => ui.openLyricsEditor(song.id) },
    { label: 'Import lyrics (.lrc)', icon: Import, onClick: () => void window.auralis.lyrics.importLrc(song.id).then((s) => s && ui.toast('Lyrics imported.', 'success')) },
    { label: 'Go to album', icon: Disc3, onClick: () => ui.navigate(`album/${encodeURIComponent(`${(song.album || 'Unknown Album').toLowerCase()}::${(song.albumArtist || song.artist || 'Unknown Artist').toLowerCase()}`)}`), hidden: !song.album, separatorBefore: true },
    { label: 'Go to artist', icon: User, onClick: () => ui.navigate(`artist/${encodeURIComponent(song.artist)}`) },
    { label: 'Open on ' + platformLabel(song.platform), icon: ExternalLink, onClick: () => void window.auralis.app.openExternal(song.externalUrl || ''), hidden: !song.externalUrl },
    { label: 'Show in folder', icon: FolderOpen, onClick: () => window.auralis.app.showItemInFolder(song.path), hidden: !isLocal },
    { label: 'Remove from this playlist', icon: ListX, onClick: () => playlistId && void window.auralis.playlists.removeSong(playlistId, song.id), hidden: !playlistId, separatorBefore: true, danger: true },
    {
      label: 'Remove from library',
      icon: Trash2,
      separatorBefore: !playlistId,
      danger: true,
      onClick: () =>
        ui.openConfirm({
          title: 'Remove from library?',
          message: `“${song.title}” is removed from your Auralis library. The original file on your disk is not touched.`,
          confirmLabel: 'Remove',
          danger: true,
          onConfirm: async () => {
            const res = await window.auralis.library.removeSong(song.id, false)
            usePlayer.getState().removeSong(song.id)
            ui.toast(res.ok ? 'Removed from library.' : res.error || 'Could not remove the song.', res.ok ? 'success' : 'error')
          }
        })
    },
    {
      label: 'Delete file from disk…',
      icon: Trash2,
      danger: true,
      hidden: !isLocal,
      onClick: () =>
        ui.openConfirm({
          title: 'Delete the original file?',
          message: `This permanently deletes “${song.path}” from your disk and removes the song from your library. This cannot be undone.`,
          confirmLabel: 'Delete file',
          danger: true,
          onConfirm: async () => {
            const res = await window.auralis.library.removeSong(song.id, true)
            if (res.ok) usePlayer.getState().removeSong(song.id)
            ui.toast(res.ok ? 'File deleted.' : res.error || 'Could not delete the file.', res.ok ? 'success' : 'error')
          }
        })
    }
  ]

  const visible = items.filter((i) => !i.hidden)
  const height = visible.length * 34 + 20
  const width = 252
  const x = Math.max(8, Math.min(menu.x - width, window.innerWidth - width - 8))
  const y = Math.max(8, Math.min(menu.y, window.innerHeight - height - 100))

  return (
    <motion.div
      ref={menuRef}
      data-context-menu
      role="menu"
      aria-label="Song actions"
      initial={{ opacity: 0, scale: 0.94, y: -4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.13 }}
      style={{ left: x, top: y, width }}
      className="fixed z-[95] origin-top-left rounded-xl border border-white/10 bg-[#140f2c]/97 p-1.5 shadow-panel backdrop-blur-2xl"
    >
      {visible.map((item, i) => (
        <div key={item.label}>
          {item.separatorBefore && i > 0 && <div className="mx-2 my-1 h-px bg-white/[0.07]" />}
          <button
            role="menuitem"
            onClick={() => {
              close()
              item.onClick()
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[12.5px] font-medium transition-colors ${item.danger ? 'text-rose-300 hover:bg-rose-500/15' : 'text-white/80 hover:bg-white/[0.08] hover:text-white'}`}
          >
            <item.icon className="h-[15px] w-[15px] shrink-0 opacity-75" />
            <span className="truncate">{item.label}</span>
          </button>
        </div>
      ))}
    </motion.div>
  )
}

// ---------------- Metadata editor ----------------

function MetadataEditorModal(): React.JSX.Element {
  const songId = useUI((s) => s.metadataSongId)
  const songs = useLibrary((s) => s.songs)
  const song = songs.find((s) => s.id === songId) || null
  const close = (): void => useUI.getState().openMetadataEditor(null)
  const [form, setForm] = useState({ title: '', artist: '', album: '', albumArtist: '', genre: '', year: '', trackNo: '', discNo: '' })
  const [saving, setSaving] = useState(false)
  const [writeFile, setWriteFile] = useState(false)
  const [coverTouched, setCoverTouched] = useState(false)
  const [coverPath, setCoverPath] = useState<string | null>(null)

  useEffect(() => {
    if (!song) return
    setWriteFile(false)
    setCoverTouched(false)
    setCoverPath(song.coverPath)
    setForm({
      title: song.title,
      artist: song.artist,
      album: song.album,
      albumArtist: song.albumArtist,
      genre: song.genre,
      year: song.year ? String(song.year) : '',
      trackNo: song.trackNo ? String(song.trackNo) : '',
      discNo: song.discNo ? String(song.discNo) : ''
    })
  }, [songId, song?.id])

  if (!song) return <></>

  const set = (key: keyof typeof form): ((e: React.ChangeEvent<HTMLInputElement>) => void) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      const patch = {
        title: form.title.trim() || song.title,
        artist: form.artist.trim() || 'Unknown Artist',
        album: form.album.trim() || 'Unknown Album',
        albumArtist: form.albumArtist.trim() || form.artist.trim() || 'Unknown Artist',
        genre: form.genre.trim(),
        year: form.year ? Math.max(0, Math.min(9999, parseInt(form.year, 10) || 0)) || null : null,
        trackNo: form.trackNo ? Math.max(0, parseInt(form.trackNo, 10) || 0) || null : null,
        discNo: form.discNo ? Math.max(0, parseInt(form.discNo, 10) || 0) || null : null,
        ...(coverTouched ? { coverPath } : {})
      }
      const updated = await window.auralis.library.updateSong(song.id, patch)
      if (updated) usePlayer.getState().syncSong(updated)
      useUI.getState().toast('Metadata saved to your library.', 'success')
      if (writeFile && !song.streamOnly && song.source === 'local' && song.path) {
        const res = await window.auralis.library.writeTagsToFile(song.id, patch)
        if (res.song) usePlayer.getState().syncSong(res.song)
        useUI.getState().toast(res.ok ? 'Tags also written to the audio file. A backup copy was kept.' : `Library saved, but the file was not changed: ${res.error || 'unknown error'}`, res.ok ? 'success' : 'error')
      }
      close()
    } catch (err) {
      useUI.getState().toast(`Could not save metadata: ${(err as Error).message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={songId !== null}
      onClose={close}
      title="Edit metadata"
      subtitle="Saved in your Auralis library. Original audio files are never changed unless you tick the box below."
      width="max-w-2xl"
      footer={
        <>
          <button className="btn-ghost" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </>
      }
    >
      <div className="flex gap-5">
        <div className="w-40 shrink-0">
          {song.source === 'local' && !song.streamOnly && !writeFile && (
            <p className="mb-2 text-[11px] leading-relaxed text-white/65">Changes stay in the library. The audio file is not touched.</p>
          )}
          <Artwork src={coverSrc(song)} seed={song.album || song.title} className="aspect-square w-full rounded-2xl shadow-lg" iconClassName="h-10 w-10" />
          <button
            className="btn-ghost mt-3 w-full !py-1.5 !text-xs"
            onClick={async () => {
              try {
                const updated = await window.auralis.library.setCover(song.id)
                if (updated) {
                  setCoverPath(updated.coverPath)
                  setCoverTouched(true)
                  usePlayer.getState().syncSong(updated)
                  useUI.getState().toast('Artwork updated. Press Save changes to confirm.', 'success')
                }
              } catch (err) {
                useUI.getState().toast((err as Error).message || 'Could not update artwork.', 'error')
              }
            }}
          >
            Change artwork
          </button>
          <p className="mt-2 text-[11px] leading-relaxed text-white/60">JPG, PNG, WebP or GIF. Stored as a copy in your library.</p>
        </div>
        <div className="grid flex-1 grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="label" htmlFor="meta-title">Title</label>
            <input id="meta-title" className="input" value={form.title} onChange={set('title')} />
          </div>
          <div>
            <label className="label" htmlFor="meta-artist">Artist</label>
            <input id="meta-artist" className="input" value={form.artist} onChange={set('artist')} />
          </div>
          <div>
            <label className="label" htmlFor="meta-album-artist">Album artist</label>
            <input id="meta-album-artist" className="input" value={form.albumArtist} onChange={set('albumArtist')} />
          </div>
          <div>
            <label className="label" htmlFor="meta-album">Album</label>
            <input id="meta-album" className="input" value={form.album} onChange={set('album')} />
          </div>
          <div>
            <label className="label" htmlFor="meta-genre">Genre</label>
            <input id="meta-genre" className="input" value={form.genre} onChange={set('genre')} />
          </div>
          <div>
            <label className="label" htmlFor="meta-year">Release year</label>
            <input id="meta-year" className="input" type="number" min={0} max={9999} value={form.year} onChange={set('year')} placeholder="2026" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="meta-track-no">Track no.</label>
              <input id="meta-track-no" className="input" type="number" min={0} value={form.trackNo} onChange={set('trackNo')} placeholder="1" />
            </div>
            <div>
              <label className="label" htmlFor="meta-disc-no">Disc no.</label>
              <input id="meta-disc-no" className="input" type="number" min={0} value={form.discNo} onChange={set('discNo')} placeholder="1" />
            </div>
          </div>
        </div>
      </div>
      {song.source === 'local' && !song.streamOnly && (
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.03] p-3 text-xs text-white/60">
          <input type="checkbox" className="mt-0.5" checked={writeFile} onChange={(e) => setWriteFile(e.target.checked)} />
          <span>
            <span className="block font-medium text-white/80">Also write these tags into the audio file (optional)</span>
            <span className="mt-0.5 block text-white/65">Auralis keeps a backup copy first. The audio data is not re-encoded. Leave this off to change the library only.</span>
          </span>
        </label>
      )}
    </Modal>
  )
}

// ---------------- Playlist form (create / rename) ----------------

function PlaylistFormModal(): React.JSX.Element {
  const form = useUI((s) => s.playlistForm)
  const close = (): void => useUI.getState().openPlaylistForm(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!form) return
    setName(form.mode === 'rename' && form.playlist ? form.playlist.name : '')
    setDescription(form.mode === 'rename' && form.playlist ? form.playlist.description : '')
  }, [form])

  const submit = async (): Promise<void> => {
    if (!name.trim()) return
    setBusy(true)
    try {
      if (form?.mode === 'folder') {
        if (form.folder) await window.auralis.playlists.renameFolder(form.folder.id, name)
        else await window.auralis.playlists.createFolder(name)
        useUI.getState().toast(form.folder ? 'Folder renamed.' : 'Folder created.', 'success')
      } else if (form?.mode === 'rename' && form.playlist) {
        await window.auralis.playlists.rename(form.playlist.id, name, description)
        useUI.getState().toast('Playlist updated.', 'success')
      } else if (form) {
        const pl = await window.auralis.playlists.create(name, form.songIds || [])
        if (form.songIds?.length) await window.auralis.playlists.rename(pl.id, name, description)
        useUI.getState().toast(`Playlist “${pl.name}” created.`, 'success')
        if (form.songIds?.length) useUI.getState().navigate(`playlist/${pl.id}`)
      }
      close()
    } catch (err) {
      useUI.getState().toast(`Could not save the playlist: ${(err as Error).message}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={!!form && form.mode !== 'folder'}
      onClose={close}
      title={form?.mode === 'folder' ? (form.folder ? 'Rename folder' : 'New folder') : form?.mode === 'rename' ? 'Rename playlist' : 'Create playlist'}
      width="max-w-md"
      footer={
        <>
          <button className="btn-ghost" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => void submit()} disabled={!name.trim() || busy}>
            {form?.mode === 'folder' ? (form.folder ? 'Save folder' : 'Create folder') : form?.mode === 'rename' ? 'Save' : 'Create playlist'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="label" htmlFor="playlist-name">{form?.mode === 'folder' ? 'Folder name' : 'Playlist name'}</label>
          <input id="playlist-name" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void submit()} placeholder="e.g. Late night drive" maxLength={80} />
        </div>
        <div>
          <label className="label" htmlFor="playlist-description">Description (optional)</label>
          <textarea id="playlist-description" className="input min-h-[76px]" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is this playlist for?" maxLength={240} />
        </div>
        {form?.mode === 'create' && (form.songIds?.length ?? 0) > 0 && (
          <p className="text-xs text-white/65">{pluralize(form.songIds!.length, 'song')} will be added to the new playlist.</p>
        )}
      </div>
    </Modal>
  )
}

// ---------------- Playlist picker (add songs to playlist) ----------------

function PlaylistPickerModal(): React.JSX.Element {
  const picker = useUI((s) => s.playlistPicker)
  const playlists = useLibrary((s) => s.playlists)
  const close = (): void => useUI.getState().openPlaylistPicker(null)

  const addTo = async (playlistId: number, playlistName: string): Promise<void> => {
    await window.auralis.playlists.addSongs(playlistId, picker?.songIds || [])
    useUI.getState().toast(`Added to “${playlistName}”.`, 'success')
    close()
  }

  return (
    <Modal open={!!picker} onClose={close} title="Add to playlist" width="max-w-md">
      <div className="space-y-2">
        {playlists.length === 0 && <p className="py-3 text-sm text-white/65">You have no playlists yet. Create one below.</p>}
        {playlists.map((pl) => (
          <button
            key={pl.id}
            onClick={() => void addTo(pl.id, pl.name)}
            className="flex w-full items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] p-2.5 text-left transition hover:border-white/15 hover:bg-white/[0.07]"
          >
            <Artwork src={coverSrc(pl) || coverSrc(pl.songs.find((s) => coverSrc(s)) || {})} seed={pl.name} className="h-10 w-10 rounded-lg" iconClassName="h-4 w-4" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white/90">{pl.name}</p>
              <p className="text-xs text-white/65">{pluralize(pl.songs.length, 'song')}</p>
            </div>
            <Plus className="h-4 w-4 text-white/65" />
          </button>
        ))}
        <button
          className="btn-ghost mt-3 w-full"
          onClick={() => {
            const songIds = picker?.songIds || []
            close()
            useUI.getState().openPlaylistForm({ mode: 'create', songIds })
          }}
        >
          <Plus className="h-4 w-4" /> New playlist
        </button>
      </div>
    </Modal>
  )
}

// ---------------- Lyrics editor ----------------

function LyricsEditorModal(): React.JSX.Element {
  const songId = useUI((s) => s.lyricsEditorSongId)
  const songs = useLibrary((s) => s.songs)
  const song = songs.find((s) => s.id === songId) || null
  const close = (): void => useUI.getState().openLyricsEditor(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const synced = useMemo(() => hasTimestamps(text), [text])

  useEffect(() => {
    if (song) setText(song.lyrics || '')
  }, [songId])

  if (!song) return <></>

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      const updated = await window.auralis.lyrics.save(song.id, text, synced)
      if (updated) usePlayer.getState().syncSong(updated)
      useUI.getState().toast(synced ? 'Synced lyrics saved.' : 'Lyrics saved.', 'success')
      close()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={songId !== null}
      onClose={close}
      title={`Lyrics — ${song.title}`}
      subtitle={synced ? 'Timestamps detected: lyrics will scroll in sync.' : 'Plain lyrics. Add [mm:ss.xx] timestamps for synchronized lines.'}
      width="max-w-2xl"
      footer={
        <>
          <button
            className="btn-ghost mr-auto"
            onClick={async () => {
              const updated = await window.auralis.lyrics.importLrc(song.id)
              if (updated?.lyrics) {
                setText(updated.lyrics)
                usePlayer.getState().syncSong(updated)
                useUI.getState().toast('LRC file loaded. Review it and press Save.', 'info')
              }
            }}
          >
            <Import className="h-4 w-4" /> Import .lrc
          </button>
          <button className="btn-ghost" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => void save()} disabled={busy}>
            {busy ? 'Saving…' : 'Save lyrics'}
          </button>
        </>
      }
    >
      <textarea
        aria-label={`Lyrics for ${song.title}`}
        className="input min-h-[320px] font-mono text-[13px] leading-relaxed"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'[00:12.40] First line of the song\n[00:16.80] Second line of the song'}
        spellCheck={false}
      />
    </Modal>
  )
}

// ---------------- Confirm dialog ----------------

function ConfirmDialog(): React.JSX.Element {
  const confirm = useUI((s) => s.confirm)
  const close = (): void => useUI.getState().openConfirm(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => setBusy(false), [confirm])

  return (
    <Modal
      open={!!confirm}
      onClose={close}
      title={confirm?.title}
      width="max-w-md"
      footer={
        <>
          <button className="btn-ghost" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button
            className={confirm?.danger ? 'btn-danger' : 'btn-primary'}
            disabled={busy}
            onClick={async () => {
              if (!confirm) return
              setBusy(true)
              try {
                await confirm.onConfirm()
                close()
              } catch (err) {
                useUI.getState().toast((err as Error).message || 'Action failed.', 'error')
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? 'Working…' : confirm?.confirmLabel || 'Confirm'}
          </button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-white/65">{confirm?.message}</p>
    </Modal>
  )
}

// ---------------- Keyboard shortcuts help ----------------

function ShortcutsModal(): React.JSX.Element {
  const open = useUI((s) => s.shortcutsOpen)
  const close = (): void => useUI.getState().setPanel('shortcutsOpen', false)
  const settings = useSettings((s) => s.settings)
  const map = useMemo(() => effectiveShortcuts(settings?.shortcuts || {}), [settings?.shortcuts])
  return (
    <Modal
      open={open}
      onClose={close}
      title="Keyboard shortcuts"
      subtitle="Shortcuts work everywhere except inside text fields. Change them in Settings → Keyboard Shortcuts."
      width="max-w-2xl"
    >
      <div className="grid gap-1.5 md:grid-cols-2">
        {SHORTCUTS.map((def) => (
          <div key={def.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.025] px-3.5 py-2.5">
            <span className="text-xs text-white/65">{def.label}</span>
            {map[def.id] ? (
              <kbd className="shrink-0 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[11px] font-semibold text-white/70">{comboLabel(map[def.id])}</kbd>
            ) : (
              <span className="text-[11px] text-white/60">Not set</span>
            )}
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.025] px-3.5 py-2.5">
          <span className="text-xs text-white/65">Close overlays and dialogs</span>
          <kbd className="shrink-0 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[11px] font-semibold text-white/70">Esc</kbd>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-white/[0.025] px-3.5 py-2.5">
          <span className="text-xs text-white/65">Media keys (system-wide, can be turned off)</span>
          <kbd className="shrink-0 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[11px] font-semibold text-white/70">Play / Next / Prev / Stop</kbd>
        </div>
      </div>
    </Modal>
  )
}

export function Overlays(): React.JSX.Element {
  return (
    <>
      <ContextMenu />
      <MetadataEditorModal />
      <PlaylistFormModal />
      <PlaylistPickerModal />
      <LyricsEditorModal />
      <ConfirmDialog />
      <ShortcutsModal />
    </>
  )
}

// Re-export icons used by pages for convenience
export { Music2 }
