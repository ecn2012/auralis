import { describe, expect, it } from 'vitest'
import { clampEq, EQ_FREQUENCIES, EQ_MAX_DB, EQ_MIN_DB, EQ_PRESETS, normalizeBands } from '../src/shared/eq'
import { validateEmail, validatePassword, validateUsername, isHttpUrl } from '../src/shared/validation'

describe('equalizer helpers', () => {
  it('has ten bands and presets with ten bands each', () => {
    expect(EQ_FREQUENCIES).toHaveLength(10)
    for (const [name, bands] of Object.entries(EQ_PRESETS)) {
      expect(bands, name).toHaveLength(10)
      for (const b of bands) expect(b).toBeGreaterThanOrEqual(EQ_MIN_DB)
      for (const b of bands) expect(b).toBeLessThanOrEqual(EQ_MAX_DB)
    }
  })

  it('clamps equalizer gains', () => {
    expect(clampEq(99)).toBe(12)
    expect(clampEq(-99)).toBe(-12)
    expect(clampEq(3.26)).toBe(3.3)
  })

  it('normalises invalid band arrays to flat', () => {
    expect(normalizeBands(null)).toEqual(EQ_PRESETS.Flat)
    expect(normalizeBands([1, 2, 3])).toEqual(EQ_PRESETS.Flat)
    expect(normalizeBands(['5', 99, -99, 0, 0, 0, 0, 0, 0, 0])).toEqual([5, 12, -12, 0, 0, 0, 0, 0, 0, 0])
  })
})

describe('validation', () => {
  it('validates usernames', () => {
    expect(validateUsername('smoke_user')).toBeNull()
    expect(validateUsername('ab')).not.toBeNull()
    expect(validateUsername('has space')).not.toBeNull()
    expect(validateUsername('bad!char')).not.toBeNull()
  })

  it('validates emails', () => {
    expect(validateEmail('user@example.com')).toBeNull()
    expect(validateEmail('nope')).not.toBeNull()
    expect(validateEmail('a@b')).not.toBeNull()
  })

  it('validates passwords', () => {
    expect(validatePassword('SmokeTest123')).toBeNull()
    expect(validatePassword('short1')).not.toBeNull()
    expect(validatePassword('onlyletters')).not.toBeNull()
    expect(validatePassword('12345678')).not.toBeNull()
  })

  it('accepts only http and https URLs', () => {
    expect(isHttpUrl('https://example.com/x.mp3')).toBe(true)
    expect(isHttpUrl('http://127.0.0.1:8080/a.wav')).toBe(true)
    expect(isHttpUrl('file:///C:/x.mp3')).toBe(false)
    expect(isHttpUrl('javascript:alert(1)')).toBe(false)
  })
})
