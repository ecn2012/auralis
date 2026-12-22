#!/usr/bin/env node
// Runs the built app through the automated smoke test (src/main/harness.ts) against a
// throw-away user-data folder and a private sync server. Exits non-zero when a check fails.
//
//   npm run build && npm run smoke
//
// Set AURALIS_KEEP_SMOKE=1 to keep the temporary folder (log, report, database).

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSyncServer } from '../server/sync-server.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const work = mkdtempSync(join(tmpdir(), 'auralis-smoke-'))
const userData = join(work, 'user-data')
const reportFile = join(work, 'report.json')

if (!existsSync(join(root, 'out', 'main', 'index.js'))) {
  console.error('Build output not found. Run "npm run build" first.')
  process.exit(1)
}

const server = createSyncServer(join(work, 'sync-db.json'))
await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
const port = server.address().port

const electronBin = resolve(
  root,
  'node_modules',
  'electron',
  'dist',
  process.platform === 'win32' ? 'electron.exe' : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron'
)
if (!existsSync(electronBin)) {
  console.error(`Electron binary not found at ${electronBin}. Run "node node_modules/electron/install.js" first.`)
  process.exit(1)
}

console.log(`Running smoke test (sync server on 127.0.0.1:${port}, data in ${work})`)
const child = spawn(electronBin, [root], {
  cwd: root,
  env: {
    ...process.env,
    AURALIS_USER_DATA: userData,
    AURALIS_SMOKE: reportFile,
    AURALIS_SMOKE_SYNC_URL: `http://127.0.0.1:${port}`
  },
  stdio: 'inherit'
})

const exitCode = await new Promise((resolveExit) => {
  const timer = setTimeout(() => {
    console.error('Smoke test timed out after 180 seconds.')
    child.kill()
  }, 180_000)
  child.on('exit', (code) => {
    clearTimeout(timer)
    resolveExit(code ?? 1)
  })
})

server.close()

let report = null
try {
  report = JSON.parse(readFileSync(reportFile, 'utf8'))
} catch {
  // no report written
}

if (!report) {
  console.error('Smoke test did not write a report. The app exited with code', exitCode)
  if (process.env.AURALIS_KEEP_SMOKE) console.error('Temporary folder kept:', work)
  process.exit(1)
}

for (const c of report.checks) {
  if (!c.ok) console.error(`  FAIL ${c.name}${c.detail ? ` — ${c.detail}` : ''}`)
}
console.log(`Smoke test: ${report.passed} passed, ${report.failed} failed${report.error ? `, error: ${report.error}` : ''}`)

const ok = report.failed === 0 && !report.error
if (process.env.AURALIS_KEEP_SMOKE) {
  console.log('Temporary folder kept:', work)
} else {
  try {
    rmSync(work, { recursive: true, force: true })
  } catch {}
}
process.exit(ok && exitCode === 0 ? 0 : 1)
