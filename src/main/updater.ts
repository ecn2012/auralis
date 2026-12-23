// Automatic update checker. Asks GitHub for the latest published release and
// reports whether a newer version exists. Downloading stays in the user's browser.
import type { UpdateStatus } from '../shared/types'
import { buildUpdateStatus, releaseApiUrl, type GithubRelease } from '../shared/update'

const OWNER = 'ecn2012'
const REPO = 'auralis'
const TIMEOUT_MS = 10000
const DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000

export class UpdateChecker {
  private last: UpdateStatus | null = null
  private timer: NodeJS.Timeout | null = null
  private firstTimer: NodeJS.Timeout | null = null
  private inFlight: Promise<UpdateStatus> | null = null

  constructor(
    private getCurrentVersion: () => string,
    private onStatus: (status: UpdateStatus) => void
  ) {}

  get lastStatus(): UpdateStatus | null {
    return this.last
  }

  check(): Promise<UpdateStatus> {
    if (this.inFlight) return this.inFlight
    this.inFlight = this.run().finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  private async run(): Promise<UpdateStatus> {
    const checkedAt = Date.now()
    const currentVersion = this.getCurrentVersion()
    let status: UpdateStatus
    try {
      const res = await fetch(releaseApiUrl(OWNER, REPO), {
        headers: {
          'User-Agent': `Auralis/${currentVersion}`,
          Accept: 'application/vnd.github+json'
        },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
      if (res.status === 404) {
        status = {
          currentVersion,
          latestVersion: null,
          available: false,
          url: null,
          notes: '',
          publishedAt: null,
          checkedAt,
          error: 'No published release was found.'
        }
      } else if (!res.ok) {
        throw new Error(res.status === 403 || res.status === 429 ? 'GitHub rate limit reached. Try again later.' : `GitHub returned HTTP ${res.status}.`)
      } else {
        const release = (await res.json()) as GithubRelease
        status = buildUpdateStatus(currentVersion, release, checkedAt)
      }
    } catch (err) {
      const message = (err as Error).name === 'TimeoutError' ? 'The update check timed out.' : (err as Error).message || 'Could not check for updates.'
      status = {
        currentVersion,
        latestVersion: null,
        available: false,
        url: null,
        notes: '',
        publishedAt: null,
        checkedAt,
        error: message
      }
    }
    this.last = status
    this.onStatus(status)
    return status
  }

  /** Checks once shortly after start, then every few hours while `enabled()` is true. */
  startAuto(enabled: () => boolean, firstDelayMs = 6000, intervalMs = DEFAULT_INTERVAL_MS): void {
    this.stopAuto()
    this.firstTimer = setTimeout(() => {
      if (enabled()) void this.check()
    }, firstDelayMs)
    this.timer = setInterval(() => {
      if (enabled()) void this.check()
    }, intervalMs)
  }

  stopAuto(): void {
    if (this.firstTimer) clearTimeout(this.firstTimer)
    if (this.timer) clearInterval(this.timer)
    this.firstTimer = null
    this.timer = null
  }
}
