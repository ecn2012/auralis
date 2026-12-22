// Equalizer presets and band layout shared by renderer and tests.

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const

export const EQ_LABELS = ['32', '64', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'] as const

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [8, 7, 5, 3, 1, 0, 0, 0, 0, 0],
  'Bass Cut': [-8, -6, -4, -2, 0, 0, 0, 0, 0, 0],
  'Treble Boost': [0, 0, 0, 0, 0, 1, 3, 5, 7, 8],
  'V-Shape': [7, 5, 2, 0, -1, -1, 0, 2, 5, 7],
  Vocal: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
  Rock: [5, 4, 2, 0, -1, 0, 2, 4, 5, 5],
  Pop: [-1, 1, 3, 4, 3, 1, 0, 1, 2, 2],
  Jazz: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
  Electronic: [6, 5, 2, 0, -2, 1, 1, 3, 5, 6],
  'Lo-Fi': [4, 3, 2, 0, -1, -2, -3, -4, -5, -6],
  Classical: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4]
}

export const EQ_MIN_DB = -12
export const EQ_MAX_DB = 12

export function clampEq(value: number): number {
  return Math.max(EQ_MIN_DB, Math.min(EQ_MAX_DB, Math.round(value * 10) / 10))
}

export function normalizeBands(bands: unknown): number[] {
  if (!Array.isArray(bands) || bands.length !== EQ_FREQUENCIES.length) return [...EQ_PRESETS.Flat]
  return bands.map((b) => clampEq(Number(b) || 0))
}
