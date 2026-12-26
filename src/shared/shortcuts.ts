// Keyboard shortcut definitions and matching shared by the renderer, Settings and tests.

export interface ShortcutDef {
  id: string
  label: string
  /** Default key combination, for example "Space" or "Ctrl+Right". Empty means no default. */
  defaultCombo: string
}

/** Configurable in-app shortcuts. Media keys are registered separately in the main process. */
export const SHORTCUTS: ShortcutDef[] = [
  { id: 'toggle', label: 'Play / pause', defaultCombo: 'Space' },
  { id: 'next', label: 'Next track', defaultCombo: 'Ctrl+Right' },
  { id: 'prev', label: 'Previous track', defaultCombo: 'Ctrl+Left' },
  { id: 'volumeUp', label: 'Volume up', defaultCombo: 'Ctrl+Up' },
  { id: 'volumeDown', label: 'Volume down', defaultCombo: 'Ctrl+Down' },
  { id: 'mute', label: 'Mute / unmute', defaultCombo: 'M' },
  { id: 'shuffle', label: 'Toggle shuffle', defaultCombo: 'S' },
  { id: 'repeat', label: 'Cycle repeat mode', defaultCombo: 'R' },
  { id: 'queue', label: 'Open / close the queue', defaultCombo: 'Q' },
  { id: 'nowPlaying', label: 'Open Now Playing & lyrics', defaultCombo: 'L' },
  { id: 'equalizer', label: 'Open the equaliser', defaultCombo: 'E' },
  { id: 'favorite', label: 'Toggle favourite on the current song', defaultCombo: 'F' },
  { id: 'search', label: 'Search', defaultCombo: 'Ctrl+K' },
  { id: 'importFiles', label: 'Import music files', defaultCombo: 'Ctrl+O' },
  { id: 'importFolder', label: 'Import a folder', defaultCombo: 'Ctrl+Shift+O' },
  { id: 'settings', label: 'Open Settings', defaultCombo: 'Ctrl+,' },
  { id: 'visualizer', label: 'Show / hide the visualiser', defaultCombo: 'V' },
  { id: 'shortcuts', label: 'Show keyboard shortcuts', defaultCombo: '?' }
]

export type ShortcutMap = Record<string, string>

export interface ParsedCombo {
  ctrl: boolean
  shift: boolean
  alt: boolean
  key: string
}

/** Key names that work without modifiers. Letters, digits, F1-F12, Space, Tab, arrows and common navigation keys. */
const PLAIN_KEY = /^([a-z0-9]|space|tab|enter|escape|backspace|delete|home|end|pageup|pagedown|left|right|up|down|f[1-9]|f1[0-2])$/

const ALIASES: Record<string, string> = {
  ' ': 'space',
  spacebar: 'space',
  esc: 'escape',
  del: 'delete',
  return: 'enter',
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  control: 'ctrl',
  command: 'ctrl',
  cmd: 'ctrl',
  super: 'ctrl',
  win: 'ctrl',
  meta: 'ctrl'
}

function normalizeKey(raw: string): string {
  const lower = raw.toLowerCase()
  return ALIASES[lower] ?? lower
}

/**
 * Parses a key combination such as "Ctrl+Shift+O" or "Space".
 * Returns null when the text is not a valid combination.
 * A plain key needs a modifier unless it is a letter, digit, function key or navigation key.
 */
export function parseCombo(input: string): ParsedCombo | null {
  if (typeof input !== 'string') return null
  const parts = input.split('+').map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return null
  let ctrl = false
  let shift = false
  let alt = false
  let key = ''
  for (const part of parts) {
    const k = normalizeKey(part)
    if (k === 'ctrl' && !ctrl) ctrl = true
    else if (k === 'shift' && !shift) shift = true
    else if (k === 'alt' && !alt) alt = true
    else if (k === '?' && !key) {
      shift = true
      key = '?'
    } else if (!key) key = k
    else return null
  }
  const single = key.length === 1
  const validKey = PLAIN_KEY.test(key) || key === '?' || (single && (ctrl || alt))
  if (!key || !validKey) return null
  if ((key === 'tab' || key === 'enter' || key === 'escape') && !ctrl && !alt && !shift) return null
  return { ctrl, shift, alt, key }
}

/** Formats a parsed combination in a stable, readable order: Ctrl+Alt+Shift+Key. */
export function formatCombo(combo: ParsedCombo): string {
  const names: string[] = []
  if (combo.ctrl) names.push('Ctrl')
  if (combo.alt) names.push('Alt')
  if (combo.shift) names.push('Shift')
  const keyName = combo.key.length === 1 ? combo.key.toUpperCase() : combo.key[0].toUpperCase() + combo.key.slice(1)
  return names.concat(keyName).join('+')
}

function canonical(combo: ParsedCombo): string {
  return [combo.ctrl ? '1' : '0', combo.alt ? '1' : '0', combo.shift ? '1' : '0', combo.key].join('|')
}

/** Canonical form for duplicate detection; empty string when invalid. */
export function comboKey(input: string): string {
  const c = parseCombo(input)
  return c ? canonical(c) : ''
}

export interface KeyEventLike {
  key: string
  code?: string
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey?: boolean
  repeat?: boolean
}

/** True when a keyboard event matches the combination. Ctrl or Meta both count as Ctrl. */
export function matchesCombo(combo: string | ParsedCombo | null | undefined, e: KeyEventLike): boolean {
  const c = typeof combo === 'string' ? parseCombo(combo) : combo || null
  if (!c) return false
  if (!!c.ctrl !== (e.ctrlKey || !!e.metaKey)) return false
  if (c.alt !== e.altKey) return false
  if (c.shift !== e.shiftKey) return false
  const key = normalizeKey(e.key || '')
  if (c.key === key) return true
  // Some keyboard layouts report Shift+/ under another character; the physical key still matches "?".
  if (!c.ctrl && !c.alt && c.shift && c.key === '?' && e.code === 'Slash') return true
  return false
}

/**
 * Validates a stored shortcut map. Missing entries use the default. Invalid combinations,
 * unknown ids and combinations used twice are removed (the second one falls back to default).
 */
export function sanitizeShortcuts(input: unknown): ShortcutMap {
  const out: ShortcutMap = {}
  const raw = typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  const used = new Set<string>()
  for (const def of SHORTCUTS) {
    const parsed = typeof raw[def.id] === 'string' ? parseCombo(raw[def.id] as string) : null
    const candidate = parsed ? formatCombo(parsed) : ''
    const defParsed = parseCombo(def.defaultCombo)
    const defValue = defParsed ? formatCombo(defParsed) : ''
    const value = raw[def.id] === '' ? '' : candidate || defValue
    const key = value ? comboKey(value) : ''
    if (value && (!key || used.has(key))) {
      const defKey = comboKey(defValue)
      if (defKey && !used.has(defKey)) {
        out[def.id] = defValue
        used.add(defKey)
      }
      continue
    }
    if (value) used.add(key)
    out[def.id] = value
  }
  return out
}

/** The full shortcut map for a settings object: defaults with the user's overrides on top. */
export function effectiveShortcuts(custom: ShortcutMap | undefined | null): ShortcutMap {
  return sanitizeShortcuts(custom || {})
}

/**
 * Returns the action for a keyboard event, or null when nothing matches.
 * Actions are checked against the user's shortcuts first, then the built-in alternatives.
 */
export function matchShortcut(e: KeyEventLike, shortcuts: ShortcutMap): string | null {
  const map = effectiveShortcuts(shortcuts)
  for (const def of SHORTCUTS) {
    const combo = map[def.id]
    if (combo && matchesCombo(combo, e)) return def.id
  }
  // Built-in alternatives that are always available.
  if (e.ctrlKey || e.metaKey) {
    const key = (e.key || '').toLowerCase()
    if (!e.altKey && !e.shiftKey && key === 'f') return 'search'
  }
  return null
}

/** Builds a stored combination from a keyboard event, or null when the key cannot be used. */
export function eventToCombo(e: KeyEventLike): string | null {
  const key = normalizeKey(e.key || '')
  if (!key || key === 'ctrl' || key === 'shift' || key === 'alt' || key === 'meta' || key === 'os' || key === 'dead') return null
  const combo: ParsedCombo = { ctrl: !!(e.ctrlKey || e.metaKey), shift: !!e.shiftKey, alt: !!e.altKey, key }
  const text = formatCombo(combo)
  return parseCombo(text) ? text : null
}

/** Human-readable key label for the shortcut list, for example "Ctrl + Right". */
export function comboLabel(combo: string): string {
  const c = parseCombo(combo)
  if (!c) return combo || 'Not set'
  return formatCombo(c).split('+').join(' + ')
}
