import { describe, expect, it } from 'vitest'
import { nameSimilarity, pickBestLyrics, type LrclibResult } from '../src/shared/lyrics'

const query = { title: 'Creep', artist: 'Radiohead', album: 'Pablo Honey', duration: 239 }

describe('online lyrics matching', () => {
  it('compares names with exact, containment and overlap rules', () => {
    expect(nameSimilarity('Creep', 'creep')).toBe(1)
    expect(nameSimilarity('Creep', 'Creep (Remastered)')).toBeGreaterThan(0.7)
    expect(nameSimilarity('Creep', 'Completely Different')).toBe(0)
  })

  it('prefers synced lyrics over plain lyrics', () => {
    const items: LrclibResult[] = [
      { trackName: 'Creep', artistName: 'Radiohead', duration: 239, plainLyrics: 'plain words' },
      { trackName: 'Creep', artistName: 'Radiohead', duration: 239, syncedLyrics: '[00:10.00] synced words', plainLyrics: 'plain words' }
    ]
    const picked = pickBestLyrics(items, query)
    expect(picked?.synced).toBe(true)
    expect(picked?.lyrics).toContain('synced words')
  })

  it('picks the result closest to the track duration', () => {
    const items: LrclibResult[] = [
      { trackName: 'Creep', artistName: 'Some Cover Band', duration: 180, plainLyrics: 'wrong cover' },
      { trackName: 'Creep', artistName: 'Radiohead', duration: 239, plainLyrics: 'right track' }
    ]
    const picked = pickBestLyrics(items, query)
    expect(picked?.lyrics).toBe('right track')
  })

  it('skips instrumentals and entries without lyrics', () => {
    const items: LrclibResult[] = [
      { trackName: 'Creep', artistName: 'Radiohead', duration: 239, instrumental: true, plainLyrics: 'x' },
      { trackName: 'Creep', artistName: 'Radiohead', duration: 239, plainLyrics: '   ' }
    ]
    expect(pickBestLyrics(items, query)).toBeNull()
  })

  it('rejects unrelated search results', () => {
    const items: LrclibResult[] = [{ trackName: 'Totally Other Song', artistName: 'Radiohead', plainLyrics: 'nope' }]
    expect(pickBestLyrics(items, query)).toBeNull()
    expect(pickBestLyrics([], query)).toBeNull()
  })
})
