import { describe, expect, it } from 'vitest'
import {
  SHORTCUTS,
  comboKey,
  comboLabel,
  effectiveShortcuts,
  eventToCombo,
  formatCombo,
  matchShortcut,
  matchesCombo,
  parseCombo,
  sanitizeShortcuts
} from '../src/shared/shortcuts'

function keyEvent(
  k: string,
  mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean; code: string }> = {}
): KeyboardEvent {
  return { key: k, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, code: '', ...mods } as unknown as KeyboardEvent
}

describe('shortcut definitions', () => {
  it('has parseable, unique default combinations', () => {
    const keys = SHORTCUTS.map((d) => comboKey(d.defaultCombo))
    expect(keys.every(Boolean)).toBe(true)
    expect(new Set(keys).size).toBe(SHORTCUTS.length)
  })

  it('includes play, track, volume, search, visualiser and help shortcuts', () => {
    const ids = SHORTCUTS.map((d) => d.id)
    for (const id of ['toggle', 'next', 'prev', 'volumeUp', 'volumeDown', 'search', 'visualizer', 'shortcuts']) {
      expect(ids).toContain(id)
    }
  })
})

describe('parseCombo and formatCombo', () => {
  it('parses modifiers and keys', () => {
    expect(parseCombo('Ctrl+Shift+O')).toEqual({ ctrl: true, shift: true, alt: false, key: 'o' })
    expect(parseCombo('Space')).toEqual({ ctrl: false, shift: false, alt: false, key: 'space' })
    expect(parseCombo('?')).toEqual({ ctrl: false, shift: true, alt: false, key: '?' })
    expect(parseCombo('Ctrl+,')).toEqual({ ctrl: true, shift: false, alt: false, key: ',' })
    expect(parseCombo('Command+K')).toEqual({ ctrl: true, shift: false, alt: false, key: 'k' })
  })

  it('rejects unknown keys, double keys and bare reserved keys', () => {
    expect(parseCombo('Ctrl+Nope')).toBeNull()
    expect(parseCombo('A+B')).toBeNull()
    expect(parseCombo('')).toBeNull()
    expect(parseCombo('Enter')).toBeNull()
    expect(parseCombo('Escape')).toBeNull()
    expect(parseCombo('Tab')).toBeNull()
  })

  it('formats in a stable order', () => {
    expect(formatCombo({ ctrl: true, alt: true, shift: true, key: 'o' })).toBe('Ctrl+Alt+Shift+O')
    expect(formatCombo(parseCombo('?')!)).toBe('Shift+?')
    expect(formatCombo(parseCombo('ctrl+k')!)).toBe('Ctrl+K')
    expect(comboLabel('Ctrl+Right')).toBe('Ctrl + Right')
    expect(comboLabel('')).toBe('Not set')
  })

  it('builds comparison keys', () => {
    expect(comboKey('Ctrl+Shift+O')).toBe(comboKey('ctrl+shift+o'))
    expect(comboKey('Ctrl+O')).not.toBe(comboKey('Ctrl+Shift+O'))
    expect(comboKey('')).toBe('')
    expect(comboKey('nonsense')).toBe('')
  })
})

describe('matching keys', () => {
  it('matches modifier state exactly', () => {
    expect(matchesCombo('Ctrl+Right', keyEvent('ArrowRight', { ctrlKey: true }))).toBe(true)
    expect(matchesCombo('Ctrl+Right', keyEvent('ArrowRight'))).toBe(false)
    expect(matchesCombo('Ctrl+Right', keyEvent('ArrowRight', { ctrlKey: true, shiftKey: true }))).toBe(false)
    expect(matchesCombo('M', keyEvent('m'))).toBe(true)
    expect(matchesCombo('Space', keyEvent(' '))).toBe(true)
  })

  it('treats Meta as Ctrl and matches ? with Shift', () => {
    expect(matchesCombo('Ctrl+K', keyEvent('k', { metaKey: true }))).toBe(true)
    expect(matchesCombo('Shift+?', keyEvent('?', { shiftKey: true }))).toBe(true)
    expect(matchesCombo('Shift+?', keyEvent('M', { shiftKey: true }))).toBe(false)
  })

  it('dispatches the default shortcut map', () => {
    const map = effectiveShortcuts({})
    expect(matchShortcut(keyEvent(' '), map)).toBe('toggle')
    expect(matchShortcut(keyEvent('m'), map)).toBe('mute')
    expect(matchShortcut(keyEvent('ArrowRight', { ctrlKey: true }), map)).toBe('next')
    expect(matchShortcut(keyEvent('k', { ctrlKey: true }), map)).toBe('search')
    expect(matchShortcut(keyEvent('f', { ctrlKey: true }), map)).toBe('search')
    expect(matchShortcut(keyEvent(',', { ctrlKey: true }), map)).toBe('settings')
    expect(matchShortcut(keyEvent('O', { ctrlKey: true, shiftKey: true }), map)).toBe('importFolder')
    expect(matchShortcut(keyEvent('O', { ctrlKey: true }), map)).toBe('importFiles')
    expect(matchShortcut(keyEvent('ArrowUp', { ctrlKey: true }), map)).toBe('volumeUp')
    expect(matchShortcut(keyEvent('ArrowDown', { ctrlKey: true }), map)).toBe('volumeDown')
    expect(matchShortcut(keyEvent('?', { shiftKey: true }), map)).toBe('shortcuts')
    expect(matchShortcut(keyEvent('v'), map)).toBe('visualizer')
    expect(matchShortcut(keyEvent('z'), map)).toBeNull()
  })

  it('uses user overrides and keeps Ctrl+F as a spare search key', () => {
    const map = effectiveShortcuts({ mute: 'Ctrl+Alt+M', toggle: 'Ctrl+Alt+P' })
    expect(matchShortcut(keyEvent('m', { ctrlKey: true, altKey: true }), map)).toBe('mute')
    expect(matchShortcut(keyEvent('m'), map)).toBeNull()
    expect(matchShortcut(keyEvent('f', { ctrlKey: true }), map)).toBe('search')
    const remapped = effectiveShortcuts({ search: 'Ctrl+Alt+F' })
    expect(matchShortcut(keyEvent('k', { ctrlKey: true }), remapped)).toBeNull()
    expect(matchShortcut(keyEvent('f', { ctrlKey: true }), remapped)).toBe('search')
  })

  it('ignores shortcuts that were cleared', () => {
    const map = effectiveShortcuts({ mute: '' })
    expect(map.mute).toBe('')
    expect(matchShortcut(keyEvent('m'), map)).toBeNull()
  })
})

describe('sanitizeShortcuts', () => {
  it('fills in missing defaults', () => {
    const map = sanitizeShortcuts({})
    expect(map.toggle).toBe('Space')
    expect(map.search).toBe('Ctrl+K')
    expect(map.shortcuts).toBe('Shift+?')
    expect(Object.keys(map).length).toBe(SHORTCUTS.length)
  })

  it('keeps valid overrides and cleans invalid values', () => {
    const map = sanitizeShortcuts({ mute: 'Root+M', toggle: 'Ctrl+Alt+P', unknown: 'X', next: 42 })
    expect(map.mute).toBe('M')
    expect(map.toggle).toBe('Ctrl+Alt+P')
    expect(map.next).toBe('Ctrl+Right')
    expect((map as Record<string, string>).unknown).toBeUndefined()
  })

  it('resolves duplicates by restoring the default of the later shortcut', () => {
    const map = sanitizeShortcuts({ toggle: 'Ctrl+Alt+P', shuffle: 'Ctrl+Alt+P' })
    expect(map.toggle).toBe('Ctrl+Alt+P')
    expect(map.shuffle).toBe('S')
  })

  it('allows a shortcut to be cleared with an empty string', () => {
    const map = sanitizeShortcuts({ mute: '' })
    expect(map.mute).toBe('')
    expect(map.search).toBe('Ctrl+K')
  })

  it('survives non-object input', () => {
    expect(sanitizeShortcuts(null).toggle).toBe('Space')
    expect(sanitizeShortcuts('x').toggle).toBe('Space')
    expect(sanitizeShortcuts([1, 2]).toggle).toBe('Space')
  })
})

describe('eventToCombo', () => {
  it('builds stored combinations from key events', () => {
    expect(eventToCombo(keyEvent('o', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+O')
    expect(eventToCombo(keyEvent('m'))).toBe('M')
    expect(eventToCombo(keyEvent(' '))).toBe('Space')
    expect(eventToCombo(keyEvent('?', { shiftKey: true }))).toBe('Shift+?')
    expect(eventToCombo(keyEvent(',', { ctrlKey: true }))).toBe('Ctrl+,')
  })

  it('ignores modifier-only keys and invalid keys', () => {
    expect(eventToCombo(keyEvent('Control', { ctrlKey: true }))).toBeNull()
    expect(eventToCombo(keyEvent('Shift', { shiftKey: true }))).toBeNull()
    expect(eventToCombo(keyEvent('Enter'))).toBeNull()
    expect(eventToCombo(keyEvent('F13'))).toBeNull()
  })
})
