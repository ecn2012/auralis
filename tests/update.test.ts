import { describe, expect, it } from 'vitest'
import { buildUpdateStatus, compareVersions, normalizeVersion, releaseApiUrl } from '../src/shared/update'

describe('update checker helpers', () => {
  it('normalizes tags and prerelease suffixes', () => {
    expect(normalizeVersion('v1.2.3')).toBe('1.2.3')
    expect(normalizeVersion('V2.0.0-beta.1')).toBe('2.0.0')
    expect(normalizeVersion('')).toBe('')
  })

  it('compares versions numerically', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('v1.0.0', '1.0.1')).toBe(-1)
    expect(compareVersions('2', '2.0.0')).toBe(0)
  })

  it('marks a newer stable release as available', () => {
    const status = buildUpdateStatus('1.0.0', {
      tag_name: 'v1.1.0',
      html_url: 'https://github.com/ecn2012/auralis/releases/tag/v1.1.0',
      body: 'Notes',
      published_at: '2026-12-01T00:00:00Z'
    }, 123)
    expect(status.available).toBe(true)
    expect(status.latestVersion).toBe('1.1.0')
    expect(status.currentVersion).toBe('1.0.0')
    expect(status.url).toContain('v1.1.0')
    expect(status.checkedAt).toBe(123)
  })

  it('does not report the current version or a prerelease as available', () => {
    expect(buildUpdateStatus('1.0.0', { tag_name: 'v1.0.0', html_url: 'u' }).available).toBe(false)
    expect(buildUpdateStatus('1.0.0', { tag_name: 'v2.0.0', prerelease: true, html_url: 'u' }).available).toBe(false)
    expect(buildUpdateStatus('1.0.0', { tag_name: 'v2.0.0', draft: true, html_url: 'u' }).available).toBe(false)
  })

  it('builds the GitHub latest-release URL', () => {
    expect(releaseApiUrl('ecn2012', 'auralis')).toBe('https://api.github.com/repos/ecn2012/auralis/releases/latest')
  })
})
