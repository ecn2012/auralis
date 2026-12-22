#!/usr/bin/env node
// Auralis sync server — a small, dependency-free Node.js server for cloud sync.
//
// Run locally:   npm run sync-server            (http://127.0.0.1:8787)
// Environment:   PORT, HOST, AURALIS_SYNC_DATA (path to the JSON data file)
//
// Security notes:
//  - Passwords are hashed with scrypt and a random salt.
//  - Bearer tokens are random 256-bit values; only their SHA-256 hashes are stored.
//  - The server never receives audio files. Snapshots are small JSON documents.

import { createServer } from 'node:http'
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRYPT_OPTS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const USERNAME_RE = /^[a-zA-Z0-9_]{3,24}$/

function hashPassword(password, salt) {
  return scryptSync(password, Buffer.from(salt, 'hex'), 64, SCRYPT_OPTS).toString('hex')
}

function verifyPassword(password, salt, expectedHex) {
  try {
    const actual = Buffer.from(hashPassword(password, salt), 'hex')
    const expected = Buffer.from(expectedHex, 'hex')
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function createSyncServer(dataFile) {
  let db = { users: [] }
  if (existsSync(dataFile)) {
    try {
      const parsed = JSON.parse(readFileSync(dataFile, 'utf8'))
      if (parsed && Array.isArray(parsed.users)) db = parsed
    } catch {
      db = { users: [] }
    }
  }

  const save = () => {
    mkdirSync(dirname(dataFile), { recursive: true })
    writeFileSync(dataFile, JSON.stringify(db, null, 2))
  }

  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify(body))
  }

  const readBody = (req) =>
    new Promise((resolve, reject) => {
      let size = 0
      const chunks = []
      req.on('data', (chunk) => {
        size += chunk.length
        if (size > 8 * 1024 * 1024) {
          reject(new Error('Request body is too large.'))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8')
          resolve(text ? JSON.parse(text) : {})
        } catch {
          reject(new Error('Request body is not valid JSON.'))
        }
      })
      req.on('error', reject)
    })

  const authUser = (req) => {
    const header = req.headers.authorization || ''
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
    if (!token) return null
    const tokenHash = sha256(token)
    return db.users.find((u) => (u.tokens || []).some((t) => t.hash === tokenHash)) || null
  }

  const issueToken = (user) => {
    const token = randomBytes(32).toString('hex')
    if (!Array.isArray(user.tokens)) user.tokens = []
    user.tokens.push({ hash: sha256(token), createdAt: Date.now() })
    // Keep only the 20 most recent tokens per account.
    if (user.tokens.length > 20) user.tokens = user.tokens.slice(-20)
    return token
  }

  const publicUser = (u) => ({ id: u.id, username: u.username, email: u.email })

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      const method = req.method || 'GET'

      if (method === 'GET' && url.pathname === '/health') {
        return send(res, 200, { ok: true, service: 'auralis-sync-server', version: 1 })
      }

      if (method === 'POST' && url.pathname === '/api/register') {
        const body = await readBody(req)
        const username = String(body.username || '').trim()
        const email = String(body.email || '').trim().toLowerCase()
        const password = String(body.password || '')
        if (!USERNAME_RE.test(username)) return send(res, 422, { error: 'Username must be 3–24 letters, numbers or underscores.' })
        if (!EMAIL_RE.test(email)) return send(res, 422, { error: 'Enter a valid email address.' })
        if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
          return send(res, 422, { error: 'Password must be at least 8 characters and contain letters and numbers.' })
        }
        if (db.users.some((u) => u.usernameLc === username.toLowerCase())) return send(res, 409, { error: 'That username is already registered on this sync server.' })
        if (db.users.some((u) => u.email === email)) return send(res, 409, { error: 'That email is already registered on this sync server.' })
        const salt = randomBytes(16).toString('hex')
        const user = {
          id: randomUUID(),
          username,
          usernameLc: username.toLowerCase(),
          email,
          passwordSalt: salt,
          passwordHash: hashPassword(password, salt),
          tokens: [],
          snapshot: null,
          rev: 0,
          createdAt: Date.now()
        }
        db.users.push(user)
        const token = issueToken(user)
        save()
        return send(res, 201, { token, user: publicUser(user) })
      }

      if (method === 'POST' && url.pathname === '/api/login') {
        const body = await readBody(req)
        const ident = String(body.identifier || '').trim().toLowerCase()
        const password = String(body.password || '')
        const user = db.users.find((u) => u.usernameLc === ident || u.email === ident)
        if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
          return send(res, 401, { error: 'Incorrect email/username or password.' })
        }
        const token = issueToken(user)
        save()
        return send(res, 200, { token, user: publicUser(user) })
      }

      if (url.pathname === '/api/snapshot') {
        const user = authUser(req)
        if (!user) return send(res, 401, { error: 'Not authenticated.' })
        if (method === 'GET') {
          return send(res, 200, { snapshot: user.snapshot || null, rev: user.rev || 0 })
        }
        if (method === 'PUT') {
          const body = await readBody(req)
          if (!body.snapshot || typeof body.snapshot !== 'object' || Array.isArray(body.snapshot)) {
            return send(res, 422, { error: 'A snapshot object is required.' })
          }
          user.snapshot = body.snapshot
          user.rev = (user.rev || 0) + 1
          user.updatedAt = Date.now()
          save()
          return send(res, 200, { ok: true, rev: user.rev })
        }
      }

      return send(res, 404, { error: 'Not found.' })
    } catch (err) {
      return send(res, 400, { error: err instanceof Error ? err.message : 'Bad request.' })
    }
  })

  return server
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const here = dirname(fileURLToPath(import.meta.url))
  const port = Number(process.env.PORT || 8787)
  const host = process.env.HOST || '127.0.0.1'
  const dataFile = process.env.AURALIS_SYNC_DATA || resolve(here, 'data/db.json')
  const server = createSyncServer(dataFile)
  server.listen(port, host, () => {
    console.log(`Auralis sync server listening on http://${host}:${port}`)
    console.log(`Data file: ${dataFile}`)
  })
  const shutdown = () => server.close(() => process.exit(0))
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
