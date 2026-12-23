// Helpers for the automatic update checker (GitHub Releases API).
import type { UpdateStatus } from './types'

export interface GithubRelease {
  tag_name?: string
  html_url?: string
  body?: string | null
  published_at?: string
  draft?: boolean
  prerelease?: boolean
}

/** Strips a leading "v" and any pre-release suffix: "v1.2.3-beta.1" -> "1.2.3". */
export function normalizeVersion(version: string | null | undefined): string {
  const clean = String(version || '').trim().replace(/^v/i, '')
  return clean.split(/[-+]/)[0]
}

/** Compares two version strings. Returns 1 if a > b, -1 if a < b, 0 if equal. */
export function compareVersions(a: string | null | undefined, b: string | null | undefined): number {
  const pa = normalizeVersion(a).split('.').map((n) => parseInt(n, 10) || 0)
  const pb = normalizeVersion(b).split('.').map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x > y) return 1
    if (x < y) return -1
  }
  return 0
}

export function releaseApiUrl(owner: string, repo: string): string {
  return `https://api.github.com/repos/${owner}/${repo}/releases/latest`
}

export function buildUpdateStatus(currentVersion: string, release: GithubRelease, checkedAt = Date.now()): UpdateStatus {
  const latestVersion = normalizeVersion(release.tag_name) || null
  const available = !!latestVersion && !release.draft && !release.prerelease && compareVersions(latestVersion, currentVersion) > 0
  return {
    currentVersion: normalizeVersion(currentVersion) || currentVersion,
    latestVersion,
    available,
    url: release.html_url || null,
    notes: typeof release.body === 'string' ? release.body : '',
    publishedAt: release.published_at || null,
    checkedAt,
    error: null
  }
}
