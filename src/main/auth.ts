import { randomBytes, scryptSync, timingSafeEqual, randomUUID } from 'node:crypto'
import type { Db } from './db'
import type { Account, AuthResult, SessionInfo } from '../shared/types'
import { validateEmail, validatePassword, validateUsername } from '../shared/validation'

const SCRYPT_KEYLEN = 64
const SCRYPT_OPTS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

function hashSecret(secret: string, salt: string): string {
  return scryptSync(secret, Buffer.from(salt, 'hex'), SCRYPT_KEYLEN, SCRYPT_OPTS).toString('hex')
}

function verifySecret(secret: string, salt: string, expectedHex: string): boolean {
  try {
    const actual = Buffer.from(hashSecret(secret, salt), 'hex')
    const expected = Buffer.from(expectedHex, 'hex')
    if (actual.length !== expected.length) return false
    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

function normalizeRecovery(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
}

function generateRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = randomBytes(16)
  let out = ''
  for (let i = 0; i < 16; i++) {
    out += alphabet[bytes[i] % alphabet.length]
    if (i % 4 === 3 && i < 15) out += '-'
  }
  return out
}

interface AccountRow {
  id: number
  username: string
  email: string
  display_name: string
  bio: string
  avatar_path: string | null
  password_hash: string
  password_salt: string
  recovery_hash: string
  recovery_salt: string
  created_at: number
  updated_at: number
}

function rowToAccount(r: AccountRow): Account {
  return {
    id: r.id,
    username: r.username,
    email: r.email,
    displayName: r.display_name || r.username,
    bio: r.bio || '',
    avatarPath: r.avatar_path,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

interface SessionRow {
  id: string
  account_id: number
  device_name: string
  remember: number
  created_at: number
  last_active_at: number
}

export class AuthManager {
  private currentSessionId: string | null = null

  constructor(
    private db: Db,
    private onChanged: () => void
  ) {
    const saved = this.db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', ['auth.current_session'])
    if (saved?.value) {
      const row = this.db.get<SessionRow>('SELECT * FROM sessions WHERE id = ?', [saved.value])
      if (row) this.currentSessionId = row.id
    }
  }

  private accountById(id: number): Account | null {
    const row = this.db.get<AccountRow>('SELECT * FROM accounts WHERE id = ?', [id])
    return row ? rowToAccount(row) : null
  }

  private accountRowBySession(sessionId: string | null): { session: SessionRow; account: AccountRow } | null {
    if (!sessionId) return null
    const session = this.db.get<SessionRow>('SELECT * FROM sessions WHERE id = ?', [sessionId])
    if (!session) return null
    const account = this.db.get<AccountRow>('SELECT * FROM accounts WHERE id = ?', [session.account_id])
    if (!account) return null
    return { session, account }
  }

  register(input: { username: string; email: string; password: string; confirmPassword?: string; deviceName?: string; remember?: boolean }): AuthResult {
    const username = (input.username || '').trim()
    const email = (input.email || '').trim().toLowerCase()
    const err = validateUsername(username) || validateEmail(email) || validatePassword(input.password || '')
    if (err) return { ok: false, error: err }
    if (input.confirmPassword !== undefined && input.confirmPassword !== input.password) return { ok: false, error: 'Passwords do not match.' }

    const dupU = this.db.get('SELECT 1 AS x FROM accounts WHERE username_lc = ?', [username.toLowerCase()])
    if (dupU) return { ok: false, error: 'That username is already taken.' }
    const dupE = this.db.get('SELECT 1 AS x FROM accounts WHERE email_lc = ?', [email])
    if (dupE) return { ok: false, error: 'An account with that email already exists.' }

    const salt = randomBytes(16).toString('hex')
    const recoverySalt = randomBytes(16).toString('hex')
    const recoveryCode = generateRecoveryCode()
    const now = Date.now()
    const { lastId } = this.db.run(
      `INSERT INTO accounts (username, username_lc, email, email_lc, display_name, password_hash, password_salt, recovery_hash, recovery_salt, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [username, username.toLowerCase(), email, email, username, hashSecret(input.password, salt), salt, hashSecret(normalizeRecovery(recoveryCode), recoverySalt), recoverySalt, now, now]
    )
    const session = this.createSession(lastId, input.deviceName || 'Windows PC', input.remember !== false)
    this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', ['auth.current_session', session.id])
    this.onChanged()
    return { ok: true, account: this.accountById(lastId)!, recoveryCode, sessionId: session.id }
  }

  login(input: { identifier: string; password: string; remember?: boolean; deviceName?: string }): AuthResult {
    const ident = (input.identifier || '').trim().toLowerCase()
    if (!ident || !input.password) return { ok: false, error: 'Enter your email or username and password.' }
    const row = this.db.get<AccountRow>('SELECT * FROM accounts WHERE username_lc = ? OR email_lc = ?', [ident, ident])
    if (!row) return { ok: false, error: 'Incorrect email/username or password.' }
    if (!verifySecret(input.password, row.password_salt, row.password_hash)) {
      return { ok: false, error: 'Incorrect email/username or password.' }
    }
    const session = this.createSession(row.id, input.deviceName || 'Windows PC', input.remember !== false)
    this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', ['auth.current_session', session.id])
    this.onChanged()
    return { ok: true, account: rowToAccount(row), sessionId: session.id }
  }

  logout(): void {
    if (this.currentSessionId) {
      this.db.run('DELETE FROM sessions WHERE id = ?', [this.currentSessionId])
      this.currentSessionId = null
      this.db.run('DELETE FROM settings WHERE key = ?', ['auth.current_session'])
      this.onChanged()
    }
  }

  private createSession(accountId: number, deviceName: string, remember: boolean): SessionRow {
    const now = Date.now()
    const session: SessionRow = {
      id: randomUUID(),
      account_id: accountId,
      device_name: deviceName,
      remember: remember ? 1 : 0,
      created_at: now,
      last_active_at: now
    }
    this.db.run('INSERT INTO sessions (id, account_id, device_name, remember, created_at, last_active_at) VALUES (?,?,?,?,?,?)', [
      session.id, accountId, deviceName, session.remember, now, now
    ])
    this.currentSessionId = session.id
    return session
  }

  current(): Account | null {
    const found = this.accountRowBySession(this.currentSessionId)
    if (!found) return null
    return rowToAccount(found.account)
  }

  touchSession(): void {
    if (!this.currentSessionId) return
    this.db.run('UPDATE sessions SET last_active_at = ? WHERE id = ?', [Date.now(), this.currentSessionId])
  }

  updateProfile(patch: { displayName?: string; bio?: string }): AuthResult {
    const found = this.accountRowBySession(this.currentSessionId)
    if (!found) return { ok: false, error: 'Not signed in.' }
    const displayName = patch.displayName !== undefined ? patch.displayName.trim().slice(0, 60) : found.account.display_name
    const bio = patch.bio !== undefined ? patch.bio.slice(0, 300) : found.account.bio
    this.db.run('UPDATE accounts SET display_name = ?, bio = ?, updated_at = ? WHERE id = ?', [displayName, bio, Date.now(), found.account.id])
    this.onChanged()
    return { ok: true, account: this.accountById(found.account.id)! }
  }

  setAvatar(data: Uint8Array, mime: string, saveCover: (data: Uint8Array, mime: string) => string): AuthResult {
    const found = this.accountRowBySession(this.currentSessionId)
    if (!found) return { ok: false, error: 'Not signed in.' }
    try {
      const avatarPath = saveCover(data, mime)
      this.db.run('UPDATE accounts SET avatar_path = ?, updated_at = ? WHERE id = ?', [avatarPath, Date.now(), found.account.id])
      this.onChanged()
      return { ok: true, account: this.accountById(found.account.id)! }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }

  changeUsername(newUsername: string, password: string): AuthResult {
    const found = this.accountRowBySession(this.currentSessionId)
    if (!found) return { ok: false, error: 'Not signed in.' }
    const username = newUsername.trim()
    const err = validateUsername(username)
    if (err) return { ok: false, error: err }
    if (!verifySecret(password, found.account.password_salt, found.account.password_hash)) return { ok: false, error: 'Current password is incorrect.' }
    const dup = this.db.get('SELECT 1 AS x FROM accounts WHERE username_lc = ? AND id <> ?', [username.toLowerCase(), found.account.id])
    if (dup) return { ok: false, error: 'That username is already taken.' }
    this.db.run('UPDATE accounts SET username = ?, username_lc = ?, updated_at = ? WHERE id = ?', [username, username.toLowerCase(), Date.now(), found.account.id])
    this.onChanged()
    return { ok: true, account: this.accountById(found.account.id)! }
  }

  changeEmail(newEmail: string, password: string): AuthResult {
    const found = this.accountRowBySession(this.currentSessionId)
    if (!found) return { ok: false, error: 'Not signed in.' }
    const email = newEmail.trim().toLowerCase()
    const err = validateEmail(email)
    if (err) return { ok: false, error: err }
    if (!verifySecret(password, found.account.password_salt, found.account.password_hash)) return { ok: false, error: 'Current password is incorrect.' }
    const dup = this.db.get('SELECT 1 AS x FROM accounts WHERE email_lc = ? AND id <> ?', [email, found.account.id])
    if (dup) return { ok: false, error: 'An account with that email already exists.' }
    this.db.run('UPDATE accounts SET email = ?, email_lc = ?, updated_at = ? WHERE id = ?', [email, email, Date.now(), found.account.id])
    this.onChanged()
    return { ok: true, account: this.accountById(found.account.id)! }
  }

  changePassword(currentPassword: string, newPassword: string, confirmPassword?: string): AuthResult {
    const found = this.accountRowBySession(this.currentSessionId)
    if (!found) return { ok: false, error: 'Not signed in.' }
    if (!verifySecret(currentPassword, found.account.password_salt, found.account.password_hash)) return { ok: false, error: 'Current password is incorrect.' }
    const err = validatePassword(newPassword)
    if (err) return { ok: false, error: err }
    if (confirmPassword !== undefined && confirmPassword !== newPassword) return { ok: false, error: 'Passwords do not match.' }
    if (currentPassword === newPassword) return { ok: false, error: 'The new password must be different from the current one.' }
    const salt = randomBytes(16).toString('hex')
    this.db.run('UPDATE accounts SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?', [hashSecret(newPassword, salt), salt, Date.now(), found.account.id])
    // Sign out every other session for safety.
    this.db.run('DELETE FROM sessions WHERE account_id = ? AND id <> ?', [found.account.id, found.session.id])
    this.onChanged()
    return { ok: true, account: this.accountById(found.account.id)! }
  }

  /** Resets a forgotten password with the one-time recovery code shown at registration. */
  resetPasswordWithRecovery(input: { identifier: string; recoveryCode: string; newPassword: string; confirmPassword?: string }): AuthResult {
    const ident = (input.identifier || '').trim().toLowerCase()
    const row = this.db.get<AccountRow>('SELECT * FROM accounts WHERE username_lc = ? OR email_lc = ?', [ident, ident])
    if (!row) return { ok: false, error: 'No account matches that email or username.' }
    if (!verifySecret(normalizeRecovery(input.recoveryCode || ''), row.recovery_salt, row.recovery_hash)) {
      return { ok: false, error: 'The recovery code is incorrect.' }
    }
    const err = validatePassword(input.newPassword)
    if (err) return { ok: false, error: err }
    if (input.confirmPassword !== undefined && input.confirmPassword !== input.newPassword) return { ok: false, error: 'Passwords do not match.' }
    const salt = randomBytes(16).toString('hex')
    const recoverySalt = randomBytes(16).toString('hex')
    const newRecovery = generateRecoveryCode()
    this.db.run(
      'UPDATE accounts SET password_hash = ?, password_salt = ?, recovery_hash = ?, recovery_salt = ?, updated_at = ? WHERE id = ?',
      [hashSecret(input.newPassword, salt), salt, hashSecret(normalizeRecovery(newRecovery), recoverySalt), recoverySalt, Date.now(), row.id]
    )
    this.db.run('DELETE FROM sessions WHERE account_id = ?', [row.id])
    if (this.currentSessionId) {
      const s = this.db.get<SessionRow>('SELECT * FROM sessions WHERE id = ?', [this.currentSessionId])
      if (!s) {
        this.currentSessionId = null
        this.db.run('DELETE FROM settings WHERE key = ?', ['auth.current_session'])
      }
    }
    this.onChanged()
    return { ok: true, account: rowToAccount(row), recoveryCode: newRecovery }
  }

  deleteAccount(password: string): AuthResult {
    const found = this.accountRowBySession(this.currentSessionId)
    if (!found) return { ok: false, error: 'Not signed in.' }
    if (!verifySecret(password, found.account.password_salt, found.account.password_hash)) return { ok: false, error: 'Password is incorrect.' }
    this.db.run('DELETE FROM sessions WHERE account_id = ?', [found.account.id])
    this.db.run('DELETE FROM accounts WHERE id = ?', [found.account.id])
    this.currentSessionId = null
    this.db.run('DELETE FROM settings WHERE key = ?', ['auth.current_session'])
    this.onChanged()
    return { ok: true }
  }

  listSessions(): SessionInfo[] {
    const found = this.accountRowBySession(this.currentSessionId)
    if (!found) return []
    return this.db
      .all<SessionRow>('SELECT * FROM sessions WHERE account_id = ? ORDER BY last_active_at DESC', [found.account.id])
      .map((s) => ({
        id: s.id,
        deviceName: s.device_name,
        createdAt: s.created_at,
        lastActiveAt: s.last_active_at,
        current: s.id === this.currentSessionId
      }))
  }

  revokeSession(sessionId: string): void {
    if (sessionId === this.currentSessionId) {
      this.logout()
      return
    }
    this.db.run('DELETE FROM sessions WHERE id = ?', [sessionId])
    this.onChanged()
  }

  /** Called on app quit: sessions created without "Remember me" do not persist. */
  endEphemeralSessions(): void {
    if (!this.currentSessionId) return
    const row = this.db.get<SessionRow>('SELECT * FROM sessions WHERE id = ?', [this.currentSessionId])
    if (row && !row.remember) {
      this.db.run('DELETE FROM sessions WHERE id = ?', [this.currentSessionId])
      this.db.run('DELETE FROM settings WHERE key = ?', ['auth.current_session'])
      this.currentSessionId = null
    }
  }
}
