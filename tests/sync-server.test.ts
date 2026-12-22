import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
// @ts-expect-error plain ESM server module without type declarations
import { createSyncServer } from '../server/sync-server.mjs'

let server: Server
let base = ''
let dataDir = ''

async function call(path: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  const res = await fetch(`${base}${path}`, init)
  return { status: res.status, body: await res.json() }
}

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'auralis-sync-test-'))
  server = createSyncServer(join(dataDir, 'db.json'))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address() as AddressInfo
  base = `http://127.0.0.1:${addr.port}`
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  try {
    rmSync(dataDir, { recursive: true, force: true })
  } catch {}
})

describe('sync server', () => {
  it('reports health', async () => {
    const res = await call('/health')
    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
  })

  it('registers an account and rejects duplicates and weak passwords', async () => {
    const weak = await call('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'weak', email: 'weak@example.com', password: 'short' }) })
    expect(weak.status).toBe(422)

    const ok = await call('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'tester', email: 'tester@example.com', password: 'SyncPass123' }) })
    expect(ok.status).toBe(201)
    expect(typeof ok.body.token).toBe('string')

    const dup = await call('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'tester', email: 'other@example.com', password: 'SyncPass123' }) })
    expect(dup.status).toBe(409)
  })

  it('logs in, rejects bad credentials and stores snapshots per user', async () => {
    const bad = await call('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: 'tester@example.com', password: 'wrong' }) })
    expect(bad.status).toBe(401)

    const login = await call('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: 'tester@example.com', password: 'SyncPass123' }) })
    expect(login.status).toBe(200)
    const token = login.body.token as string
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }

    const unauth = await call('/api/snapshot')
    expect(unauth.status).toBe(401)

    const empty = await call('/api/snapshot', { headers })
    expect(empty.status).toBe(200)
    expect(empty.body.snapshot).toBeNull()

    const snapshot = { version: 1, updatedAt: 1, playlists: [{ name: 'Road Trip' }] }
    const put = await call('/api/snapshot', { method: 'PUT', headers, body: JSON.stringify({ snapshot }) })
    expect(put.status).toBe(200)
    expect(put.body.rev).toBe(1)

    const got = await call('/api/snapshot', { headers })
    expect(got.body.snapshot).toEqual(snapshot)
  })
})
