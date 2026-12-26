import { useCallback, useEffect, useId, useState } from 'react'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Heart,
  KeyRound,
  ListMusic,
  LogIn,
  LogOut,
  Monitor,
  ShieldCheck,
  Sparkles,
  Trash2,
  User as UserIcon,
  UserPlus
} from 'lucide-react'
import type { Account, ListeningStats, SessionInfo } from '@shared/types'
import { useAuth } from '../store/features'
import { useLibrary } from '../store/library'
import { useUI } from '../store/ui'
import { PageHeader, StatCard } from '../components/Page'
import { Logo } from '../components/Logo'
import { cn, formatDate, formatDateTime, formatLongDuration, mediaUrl, pluralize, timeAgo } from '../lib/utils'

function Field({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>): React.JSX.Element {
  const id = useId()
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} className="input" {...props} />
    </div>
  )
}

// ---------------- Auth (sign in / register / recovery) ----------------

function AuthView(): React.JSX.Element {
  const setAccount = useAuth((s) => s.setAccount)
  const toast = useUI((s) => s.toast)
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null)
  const [savedCode, setSavedCode] = useState(false)

  const [identifier, setIdentifier] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNew, setConfirmNew] = useState('')

  const switchMode = (m: 'login' | 'register' | 'forgot'): void => {
    setMode(m)
    setError('')
    setRecoveryCode(null)
    setSavedCode(false)
  }

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (mode === 'login') {
        const res = await window.auralis.auth.login({ identifier, password, remember })
        if (!res.ok) setError(res.error || 'Sign in failed.')
        else {
          setAccount(res.account || null)
          toast(`Welcome back, ${res.account?.displayName || res.account?.username}.`, 'success')
        }
      } else if (mode === 'register') {
        if (password !== confirmPassword) {
          setError('Passwords do not match.')
          return
        }
        const res = await window.auralis.auth.register({ username, email, password, confirmPassword, remember })
        if (!res.ok) setError(res.error || 'Registration failed.')
        else {
          setRecoveryCode(res.recoveryCode || null)
          setAccount(res.account || null)
          setPassword('')
          setConfirmPassword('')
          toast('Account created. Welcome to Auralis.', 'success')
        }
      } else {
        if (newPassword !== confirmNew) {
          setError('Passwords do not match.')
          return
        }
        const res = await window.auralis.auth.resetPassword({ identifier, recoveryCode: code, newPassword, confirmPassword: confirmNew })
        if (!res.ok) setError(res.error || 'Password reset failed.')
        else {
          setRecoveryCode(res.recoveryCode || null)
          toast('Password reset. Save your new recovery code.', 'success')
        }
      }
    } catch (err) {
      setError((err as Error).message || 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  // Recovery-code confirmation screens
  if (recoveryCode) {
    return (
      <div className="mx-auto max-w-lg pt-6">
        <motion.div initial={{ opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} className="glass-strong overflow-hidden p-7 text-center shadow-panel">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl accent-gradient shadow-glow">
            <KeyRound className="h-6 w-6 text-white" />
          </div>
          <h2 className="font-display text-2xl font-semibold text-white">Save your recovery code</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-white/65">
            This code is the only way to reset your password if you forget it. It is shown once and stored only as a secure hash.
          </p>
          <div className="selectable mt-5 rounded-2xl border border-[color:var(--accent)]/30 bg-[color:var(--accent-soft)] px-4 py-4 font-mono text-xl font-semibold tracking-[0.14em] text-white">
            {recoveryCode}
          </div>
          <label className="mt-4 flex cursor-pointer items-center justify-center gap-2 text-xs text-white/55">
            <input type="checkbox" className="accent-[color:var(--accent)]" checked={savedCode} onChange={(e) => setSavedCode(e.target.checked)} />
            I have saved my recovery code somewhere safe
          </label>
          <button
            className="btn-primary mt-5 w-full"
            disabled={!savedCode}
            onClick={() => {
              setRecoveryCode(null)
              setSavedCode(false)
              setMode('login')
              setIdentifier(email || username)
            }}
          >
            Continue
          </button>
        </motion.div>
      </div>
    )
  }

  const tab = (id: 'login' | 'register', label: string, Icon: React.ComponentType<{ className?: string }>): React.JSX.Element => (
    <button
      key={id}
      type="button"
      aria-pressed={mode === id}
      onClick={() => switchMode(id)}
      className={cn('flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-all', mode === id ? 'bg-[color:var(--accent-soft)] text-white shadow-glow-sm' : 'text-white/65 hover:text-white')}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  )

  return (
    <div className="mx-auto max-w-md pt-2">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-4 w-fit">
          <Logo size={72} className="drop-shadow-[0_0_30px_rgba(139,92,246,0.5)]" />
        </div>
        <h1 className="text-gradient font-display text-[28px] font-semibold tracking-tight">Your Auralis account</h1>
        <p className="mx-auto mt-1.5 max-w-sm text-sm text-white/65">
          Keep your profile, playlists and preferences together — and sync them across devices when cloud sync is on. Everything works offline without an account too.
        </p>
      </div>

      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="glass-strong overflow-hidden p-6 shadow-panel">
        <div className="mb-5 flex gap-1 rounded-2xl border border-white/[0.07] bg-black/20 p-1">
          {tab('login', 'Sign in', LogIn)}
          {tab('register', 'Create account', UserPlus)}
        </div>

        <form onSubmit={(e) => void submit(e)} className="space-y-3.5">
          {mode === 'login' && (
            <>
              <Field label="Email or username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" placeholder="you@example.com" autoFocus />
              <Field label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="••••••••" />
              <div className="flex items-center justify-between pt-0.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-white/55">
                  <input type="checkbox" className="accent-[color:var(--accent)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  Remember me on this device
                </label>
                <button type="button" className="text-xs text-[color:var(--accent)] hover:underline" onClick={() => switchMode('forgot')}>
                  Forgot password?
                </button>
              </div>
            </>
          )}

          {mode === 'register' && (
            <>
              <Field label="Username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="3–24 letters, numbers, _" autoComplete="username" autoFocus maxLength={24} />
              <Field label="Email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
              <div className="grid grid-cols-2 gap-3">
                <Field label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8+ chars, letters & numbers" autoComplete="new-password" />
                <Field label="Confirm password" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Repeat password" autoComplete="new-password" />
              </div>
              <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-xs text-white/55">
                <input type="checkbox" className="accent-[color:var(--accent)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                Keep me signed in on this device
              </label>
            </>
          )}

          {mode === 'forgot' && (
            <>
              <div className="rounded-xl border border-sky-400/15 bg-sky-400/[0.05] px-3.5 py-3 text-xs leading-relaxed text-sky-100/90">
                Enter the recovery code you saved when you created your account. Auralis can then set a new password and a new recovery code.
              </div>
              <Field label="Email or username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="you@example.com" autoFocus />
              <Field label="Recovery code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX" className="input font-mono uppercase" />
              <div className="grid grid-cols-2 gap-3">
                <Field label="New password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New password" autoComplete="new-password" />
                <Field label="Confirm new password" type="password" value={confirmNew} onChange={(e) => setConfirmNew(e.target.value)} placeholder="Repeat it" autoComplete="new-password" />
              </div>
            </>
          )}

          {error && <p role="alert" className="rounded-xl border border-rose-500/25 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">{error}</p>}

          <button type="submit" className="btn-primary w-full !py-3" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Reset password'}
          </button>
          {mode === 'forgot' && (
            <button type="button" className="btn-ghost w-full !py-2.5 !text-xs" onClick={() => switchMode('login')}>
              Back to sign in
            </button>
          )}
        </form>

        <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-white/60">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Passwords are hashed with scrypt and a random salt. Your password is never stored or sent anywhere in plain text, and your local music files are never uploaded automatically.
        </p>
      </motion.div>
    </div>
  )
}

// ---------------- Signed-in profile ----------------

function SignedInView({ account }: { account: Account }): React.JSX.Element {
  const setAccount = useAuth((s) => s.setAccount)
  const songs = useLibrary((s) => s.songs)
  const playlists = useLibrary((s) => s.playlists)
  const toast = useUI((s) => s.toast)
  const navigate = useUI((s) => s.navigate)

  const [stats, setStats] = useState<ListeningStats | null>(null)
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [displayName, setDisplayName] = useState(account.displayName)
  const [bio, setBio] = useState(account.bio)
  const [busy, setBusy] = useState<string | null>(null)

  const [newUsername, setNewUsername] = useState(account.username)
  const [newEmail, setNewEmail] = useState(account.email)
  const [usernamePw, setUsernamePw] = useState('')
  const [emailPw, setEmailPw] = useState('')
  const [curPw, setCurPw] = useState('')
  const [pw1, setPw1] = useState('')
  const [pw2, setPw2] = useState('')
  const [deletePw, setDeletePw] = useState('')

  const load = useCallback(async () => {
    try {
      const [st, sess] = await Promise.all([window.auralis.history.stats(), window.auralis.auth.sessions()])
      setStats(st)
      setSessions(sess)
    } catch {}
  }, [])

  useEffect(() => {
    void load()
    setDisplayName(account.displayName)
    setBio(account.bio)
    setNewUsername(account.username)
    setNewEmail(account.email)
  }, [account, load])

  // Keep listening stats live while this page is open.
  useEffect(() => {
    const off = window.auralis.library.onChanged(() => void load())
    return off
  }, [load])

  const avatar = mediaUrl(account.avatarPath)

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: string; account?: Account } | null>, successMessage: string): Promise<void> => {
    setBusy(key)
    try {
      const res = await fn()
      if (!res) return
      if (res.ok) {
        if (res.account) setAccount(res.account)
        toast(successMessage, 'success')
        await load()
      } else {
        toast(res.error || 'Action failed.', 'error')
      }
    } catch (err) {
      toast((err as Error).message || 'Action failed.', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div>
      <PageHeader
        icon={UserIcon}
        title="Profile"
        subtitle="Your account, your listening stats and your security settings."
        actions={
          <button
            className="btn-ghost"
            onClick={async () => {
              await window.auralis.auth.logout()
              setAccount(null)
              toast('Signed out.', 'info')
            }}
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        }
      />

      {/* Identity card */}
      <div className="glass relative mb-3 overflow-hidden p-6">
        <div className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(var(--accent-rgb),0.38),transparent_65%)] blur-2xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="group relative shrink-0">
            {avatar ? (
              <img src={avatar} alt="" className="h-24 w-24 rounded-3xl object-cover shadow-xl ring-1 ring-white/15" />
            ) : (
              <div className="flex h-24 w-24 items-center justify-center rounded-3xl accent-gradient font-display text-4xl font-semibold text-white shadow-glow">
                {(account.displayName || account.username).charAt(0).toUpperCase()}
              </div>
            )}
            <button
              onClick={() => void run('avatar', () => window.auralis.auth.setAvatar(), 'Profile picture updated.')}
              disabled={busy === 'avatar'}
              className="absolute -bottom-2 -right-2 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-[#1a1438] text-white/75 shadow-lg transition hover:scale-105 hover:text-white"
              title="Change profile picture"
              aria-label="Change profile picture"
            >
              <Camera className="h-4 w-4" />
            </button>
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-[26px] font-semibold tracking-tight text-white">{account.displayName || account.username}</h1>
            <p className="text-sm text-white/65">@{account.username} · {account.email}</p>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/60">{account.bio || 'No bio yet. Tell people what you listen to.'}</p>
            <p className="mt-2 text-[11px] text-white/60">Member since {formatDate(account.createdAt)}</p>

            <div className="mt-4 grid max-w-lg gap-2.5 sm:grid-cols-[1fr_1.4fr_auto]">
              <input className="input !py-2 !text-xs" aria-label="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Display name" maxLength={60} />
              <input className="input !py-2 !text-xs" aria-label="Short bio" value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Short bio" maxLength={300} />
              <button className="btn-ghost !px-3 !py-2 !text-xs" disabled={busy === 'profile'} onClick={() => void run('profile', () => window.auralis.auth.updateProfile({ displayName, bio }), 'Profile updated.')}>
                Save profile
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Listening time" value={formatLongDuration(stats?.totalSeconds || 0)} icon={Clock} />
        <StatCard label="Total plays" value={String(stats?.totalPlays || 0)} icon={Sparkles} />
        <StatCard label="Favourite tracks" value={String(songs.filter((s) => s.favorite).length)} icon={Heart} />
        <StatCard label="Playlists" value={String(playlists.length)} icon={ListMusic} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* Top songs */}
        <div className="glass p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-[17px] font-semibold text-white">Your most played</h2>
            <button className="text-xs text-white/65 hover:text-white" onClick={() => navigate('history')}>Full history</button>
          </div>
          {stats && stats.topSongs.length > 0 ? (
            <div className="space-y-1.5">
              {stats.topSongs.slice(0, 5).map((item, i) => (
                <div key={item.song.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
                  <span className="w-4 text-center text-xs font-semibold text-white/60">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-white/90">{item.song.title}</p>
                    <p className="truncate text-[11px] text-white/65">{item.song.artist}</p>
                  </div>
                  <span className="text-[11px] tabular-nums text-white/65">{pluralize(item.plays, 'play')}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-white/65">Play some music to build your stats.</p>
          )}
        </div>

        {/* Account details */}
        <div className="glass space-y-5 p-5">
          <h2 className="font-display text-[17px] font-semibold text-white">Account details</h2>
          <div className="space-y-2.5">
            <label className="label !mb-0" htmlFor="profile-new-username">Change username</label>
            <div className="flex gap-2">
              <input id="profile-new-username" className="input !py-2 !text-xs" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} placeholder="New username" autoComplete="username" />
              <input className="input !py-2 !text-xs" type="password" aria-label="Current password to change username" value={usernamePw} onChange={(e) => setUsernamePw(e.target.value)} placeholder="Current password" autoComplete="current-password" />
              <button
                className="btn-ghost shrink-0 !px-3 !py-2 !text-xs"
                disabled={busy === 'username' || !newUsername.trim() || !usernamePw}
                onClick={() => void run('username', () => window.auralis.auth.changeUsername(newUsername, usernamePw), 'Username changed.').then(() => setUsernamePw(''))}
              >
                Update
              </button>
            </div>
          </div>
          <div className="space-y-2.5">
            <label className="label !mb-0" htmlFor="profile-new-email">Change email</label>
            <div className="flex gap-2">
              <input id="profile-new-email" className="input !py-2 !text-xs" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="New email" autoComplete="email" />
              <input className="input !py-2 !text-xs" type="password" aria-label="Current password to change email" value={emailPw} onChange={(e) => setEmailPw(e.target.value)} placeholder="Current password" autoComplete="current-password" />
              <button
                className="btn-ghost shrink-0 !px-3 !py-2 !text-xs"
                disabled={busy === 'email' || !newEmail.trim() || !emailPw}
                onClick={() => void run('email', () => window.auralis.auth.changeEmail(newEmail, emailPw), 'Email changed.').then(() => setEmailPw(''))}
              >
                Update
              </button>
            </div>
          </div>
          <div className="space-y-2.5 border-t border-white/[0.06] pt-4">
            <label className="label !mb-0" htmlFor="profile-current-password">Change password</label>
            <input id="profile-current-password" className="input !py-2 !text-xs" type="password" value={curPw} onChange={(e) => setCurPw(e.target.value)} placeholder="Current password" autoComplete="current-password" />
            <div className="flex gap-2">
              <input className="input !py-2 !text-xs" type="password" aria-label="New password" value={pw1} onChange={(e) => setPw1(e.target.value)} placeholder="New password" autoComplete="new-password" />
              <input className="input !py-2 !text-xs" type="password" aria-label="Confirm new password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Confirm new password" autoComplete="new-password" />
              <button
                className="btn-primary shrink-0 !px-3 !py-2 !text-xs"
                disabled={busy === 'password' || !curPw || !pw1}
                onClick={() =>
                  void run('password', () => window.auralis.auth.changePassword(curPw, pw1, pw2), 'Password changed. Other sessions were signed out.').then(() => {
                    setCurPw('')
                    setPw1('')
                    setPw2('')
                  })
                }
              >
                Update
              </button>
            </div>
            <p className="text-[11px] text-white/60">Changing your password signs out every other session for safety.</p>
          </div>
        </div>

        {/* Sessions */}
        <div className="glass p-5">
          <h2 className="flex items-center gap-2 font-display text-[17px] font-semibold text-white">
            <Monitor className="h-4 w-4 text-[color:var(--accent)]" /> Active sessions
          </h2>
          <p className="mt-1 text-xs text-white/65">Devices where your account is signed in. Sessions without “Remember me” end when the app closes.</p>
          <div className="mt-3 space-y-2">
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2.5">
                <Monitor className="h-4 w-4 shrink-0 text-white/65" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-white/85">
                    {s.deviceName}
                    {s.current && <span className="ml-2 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">This device</span>}
                  </p>
                  <p className="text-[11px] text-white/65">Signed in {formatDateTime(s.createdAt)} · active {timeAgo(s.lastActiveAt)}</p>
                </div>
                {!s.current && (
                  <button
                    className="btn-ghost !px-2.5 !py-1 !text-[11px] hover:!text-rose-300"
                    onClick={async () => {
                      await window.auralis.auth.revokeSession(s.id)
                      await load()
                      toast('Session signed out.', 'success')
                    }}
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
          <button className="btn-ghost mt-3 !py-1.5 !text-xs" onClick={() => navigate('platforms')}>
            Manage connected music platforms
          </button>
        </div>

        {/* Danger zone */}
        <div className="rounded-2xl border border-rose-500/20 bg-rose-950/20 p-5">
          <h2 className="flex items-center gap-2 font-display text-[17px] font-semibold text-rose-200">
            <AlertTriangle className="h-4 w-4" /> Delete account
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-white/65">
            This permanently removes your Auralis account, profile, sessions and synced data. Your local music files and library stay on this PC.
          </p>
          <div className="mt-3 flex gap-2">
            <input className="input !py-2 !text-xs" type="password" aria-label="Account password to confirm deletion" value={deletePw} onChange={(e) => setDeletePw(e.target.value)} placeholder="Confirm with your password" autoComplete="current-password" />
            <button
              className="btn-danger shrink-0 !py-2 !text-xs"
              disabled={!deletePw || busy === 'delete'}
              onClick={() => {
                const pw = deletePw
                useUI.getState().openConfirm({
                  title: 'Delete your account permanently?',
                  message: 'This cannot be undone. Your profile, sessions and synced preferences are removed.',
                  confirmLabel: 'Delete my account',
                  danger: true,
                  onConfirm: async () => {
                    const res = await window.auralis.auth.deleteAccount(pw)
                    if (res.ok) {
                      setAccount(null)
                      useUI.getState().toast('Account deleted.', 'info')
                    } else {
                      useUI.getState().toast(res.error || 'Could not delete the account.', 'error')
                    }
                  }
                })
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete…
            </button>
          </div>
        </div>
      </div>

      <p className="mt-5 flex items-center gap-2 text-[11px] text-white/60">
        <CheckCircle2 className="h-3.5 w-3.5" /> Email verification is optional and not required: Auralis works offline-first, and password recovery uses your one-time recovery code.
      </p>
    </div>
  )
}

export function ProfilePage(): React.JSX.Element {
  const account = useAuth((s) => s.account)
  return account ? <SignedInView account={account} /> : <AuthView />
}
