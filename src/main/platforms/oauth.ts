import { createServer, type Server } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { BrowserWindow } from 'electron'
import type { AuthContext, OAuthTokens, PlatformAdapter } from './types'

export function redirectUri(): string {
  return process.env.AURALIS_SPOTIFY_REDIRECT_URI || 'http://127.0.0.1:8888/callback'
}

export function makePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

export function makeState(): string {
  return randomBytes(16).toString('hex')
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c)
}

function page(title: string, message: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
  <style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(circle at 30% 20%,#1b1040,#05030c 70%);color:#e9e4ff;font-family:'Segoe UI',system-ui,sans-serif}
  .card{padding:40px 48px;border-radius:24px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);text-align:center;max-width:420px}
  h1{font-size:20px;margin:0 0 8px}p{margin:0;opacity:.75;font-size:14px;line-height:1.5}</style></head>
  <body><div class="card"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></div></body></html>`
}

/**
 * Runs an OAuth 2.0 authorization-code + PKCE flow using a loopback redirect and a
 * dedicated browser window. Resolves with the authorization code.
 */
export async function runOAuthFlow(adapter: PlatformAdapter, parent: BrowserWindow | null): Promise<{ code: string; redirectUri: string; codeVerifier: string }> {
  if (!adapter.isConfigured() || !adapter.buildAuthUrl || !adapter.exchangeCode) {
    throw new Error(`${adapter.name} is not configured. Add the required credentials to your .env file first.`)
  }
  const redirect = redirectUri()
  const url = new URL(redirect)
  const port = Number(url.port || 80)

  const { verifier, challenge } = makePkce()
  const state = makeState()
  const ctx: AuthContext = { redirectUri: redirect, state, codeVerifier: verifier, codeChallenge: challenge }
  const authUrl = adapter.buildAuthUrl(ctx)

  let resolveCode!: (code: string) => void
  let rejectCode!: (err: Error) => void
  const codePromise = new Promise<string>((resolve, reject) => {
    resolveCode = resolve
    rejectCode = reject
  })

  let settled = false
  const finish = (err: Error | null, code?: string): void => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    try {
      server.close()
    } catch {}
    try {
      authWindow?.close()
    } catch {}
    if (err) rejectCode(err)
    else resolveCode(code!)
  }

  const server: Server = createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', redirect)
      if (reqUrl.pathname !== url.pathname) {
        res.writeHead(404).end()
        return
      }
      const returnedState = reqUrl.searchParams.get('state')
      const error = reqUrl.searchParams.get('error')
      const code = reqUrl.searchParams.get('code')
      if (error) {
        res.writeHead(200, { 'Content-Type': 'text/html' }).end(page('Connection cancelled', reqUrl.searchParams.get('error_description') || error))
        finish(new Error(`Authorisation was denied: ${error}`))
        return
      }
      if (!state || returnedState !== state) {
        res.writeHead(400, { 'Content-Type': 'text/html' }).end(page('Connection failed', 'The security state did not match. Please try again.'))
        finish(new Error('OAuth state mismatch.'))
        return
      }
      if (!code) {
        res.writeHead(400, { 'Content-Type': 'text/html' }).end(page('Connection failed', 'No authorisation code was returned.'))
        finish(new Error('No authorisation code was returned.'))
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(page(`Connected to ${adapter.name}`, 'Authentication succeeded. You can close this window and return to Auralis.'))
      finish(null, code)
    } catch (err) {
      res.writeHead(500).end()
      finish(err as Error)
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', (err: NodeJS.ErrnoException) => {
      reject(new Error(`Could not start the local OAuth callback listener on port ${port}: ${err.message}`))
    })
    server.listen(port, '127.0.0.1', () => resolve())
  })

  const authWindow = new BrowserWindow({
    width: 560,
    height: 760,
    parent: parent || undefined,
    modal: false,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0b0720',
    title: `Connect ${adapter.name} — Auralis`,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  authWindow.setMenuBarVisibility(false)
  authWindow.once('ready-to-show', () => authWindow.show())
  authWindow.on('closed', () => {
    // Give the callback a moment to be processed before treating this as a cancel.
    setTimeout(() => finish(new Error('The connection window was closed before authentication completed.')), 300)
  })
  authWindow.webContents.on('will-navigate', (event, navUrl) => {
    if (navUrl.startsWith(redirect)) {
      event.preventDefault()
      // Forward the callback to the local listener.
      fetch(navUrl).catch(() => {})
    }
  })
  authWindow.loadURL(authUrl).catch((err) => finish(new Error(`Could not open the sign-in page: ${(err as Error).message}`)))

  const timer = setTimeout(() => finish(new Error('Authentication timed out after 5 minutes.')), 5 * 60 * 1000)

  // If the redirect is served by the loopback server, the window never navigates to it.
  const code = await codePromise
  return { code, redirectUri: redirect, codeVerifier: verifier }
}

export function toBasicAuth(id: string, secret: string): string {
  return `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`
}
