import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw, Save, SlidersHorizontal } from 'lucide-react'
import { EQ_FREQUENCIES, EQ_LABELS, EQ_MAX_DB, EQ_MIN_DB, EQ_PRESETS, clampEq, normalizeBands } from '@shared/eq'
import { useSettings } from '../store/settings'
import { useUI } from '../store/ui'
import { Modal } from './Modal'

export function EqualizerPanel(): React.JSX.Element {
  const settings = useSettings((s) => s.settings)
  const update = useSettings((s) => s.update)
  const [bands, setBands] = useState<number[]>(() => normalizeBands(settings?.eqBands))
  const [presetName, setPresetName] = useState('')
  const [saveOpen, setSaveOpen] = useState(false)
  const commitTimer = useRef<NodeJS.Timeout | null>(null)

  useEffect(() => {
    if (settings) setBands(normalizeBands(settings.eqBands))
  }, [settings?.eqBands])

  // Clear a pending slider commit on unmount so the timer cannot fire after the panel is gone.
  useEffect(() => {
    return () => {
      if (commitTimer.current) {
        clearTimeout(commitTimer.current)
        commitTimer.current = null
      }
    }
  }, [])

  const custom = settings?.customEqPresets || {}
  const allPresets = useMemo(() => ({ ...EQ_PRESETS, ...custom }), [custom])
  if (!settings) return <></>
  const enabled = settings.eqEnabled

  const commit = (next: number[], preset: string): void => {
    setBands(next)
    if (commitTimer.current) clearTimeout(commitTimer.current)
    commitTimer.current = setTimeout(() => {
      commitTimer.current = null
      void update({ eqBands: next, eqPreset: preset })
    }, 60)
  }

  const applyPreset = (name: string): void => {
    const values = allPresets[name]
    if (!values) return
    setBands(normalizeBands(values))
    void update({ eqBands: normalizeBands(values), eqPreset: name })
  }

  const setBand = (index: number, value: number): void => {
    const next = bands.map((b, i) => (i === index ? clampEq(value) : b))
    commit(next, 'Custom')
  }

  const reset = (): void => {
    setBands([...EQ_PRESETS.Flat])
    void update({ eqBands: [...EQ_PRESETS.Flat], eqPreset: 'Flat' })
  }

  const saveCustom = async (): Promise<void> => {
    const name = presetName.trim()
    if (!name) return
    await update({ customEqPresets: { ...custom, [name]: [...bands] }, eqPreset: name })
    setPresetName('')
    setSaveOpen(false)
    useUI.getState().toast(`Preset “${name}” saved.`, 'success')
  }

  const deleteCustom = async (name: string): Promise<void> => {
    const copy = { ...custom }
    delete copy[name]
    await update({ customEqPresets: copy, eqPreset: 'Flat' })
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            role="switch"
            aria-checked={enabled}
            aria-label="Equaliser on or off"
            onClick={() => void update({ eqEnabled: !enabled })}
            className={`relative h-6 w-11 rounded-full transition-colors duration-200 ${enabled ? 'accent-gradient shadow-glow-sm' : 'bg-white/10'}`}
            title={enabled ? 'Equalizer on' : 'Equalizer off'}
          >
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-200 ${enabled ? 'left-[22px]' : 'left-0.5'}`} />
          </button>
          <div>
            <p className="text-sm font-semibold text-white">10-band equalizer</p>
            <p className="text-[11px] text-white/65">{enabled ? 'Active on all audio output' : 'Bypassed — audio plays unmodified'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select className="input !w-44 !py-2" aria-label="Equaliser preset" value={allPresets[settings.eqPreset] ? settings.eqPreset : 'Custom'} onChange={(e) => applyPreset(e.target.value)}>
            {Object.keys(allPresets).map((name) => (
              <option key={name} value={name} className="bg-[#140f2c]">
                {name}
                {custom[name] ? ' (custom)' : ''}
              </option>
            ))}
            {!allPresets[settings.eqPreset] && (
              <option value="Custom" className="bg-[#140f2c]">
                Custom
              </option>
            )}
          </select>
          <button className="icon-btn" onClick={reset} title="Reset to flat" aria-label="Reset equaliser to flat">
            <RotateCcw className="h-4 w-4" />
          </button>
          {custom[settings.eqPreset] && (
            <button className="btn-ghost !px-3 !py-1.5 !text-xs" title="Delete this custom preset" onClick={() => void deleteCustom(settings.eqPreset)}>
              Delete preset
            </button>
          )}
        </div>
      </div>

      <div className={`mt-6 rounded-2xl border border-white/[0.06] bg-black/25 px-5 pb-5 pt-6 ring-1 ring-inset ring-white/[0.04] transition-opacity duration-300 ${enabled ? 'opacity-100' : 'opacity-55'}`}>
        <div className="flex items-end justify-between gap-2">
          {bands.map((value, i) => (
            <div key={EQ_FREQUENCIES[i]} className="flex flex-1 flex-col items-center gap-2">
              <span className="text-[10px] font-semibold tabular-nums text-white/65">{value > 0 ? '+' : ''}{value.toFixed(1)}</span>
              <input
                type="range"
                className="eq-range"
                min={EQ_MIN_DB}
                max={EQ_MAX_DB}
                step={0.5}
                value={value}
                onChange={(e) => setBand(i, Number(e.target.value))}
                aria-label={`${EQ_LABELS[i]} hertz gain`}
              />
              <span className="text-[11px] font-semibold text-white/55">{EQ_LABELS[i]}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 text-[11px] text-white/60">
          <span>Bass</span>
          <span>{EQ_MIN_DB} dB — +{EQ_MAX_DB} dB</span>
          <span>Treble</span>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="text-xs text-white/65">Changes apply immediately while music plays.</p>
        {saveOpen ? (
          <div className="flex items-center gap-2">
            <input className="input !w-44 !py-1.5 !text-xs" autoFocus aria-label="Custom preset name" value={presetName} onChange={(e) => setPresetName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void saveCustom()} placeholder="Preset name" maxLength={28} />
            <button className="btn-primary !px-3 !py-1.5 !text-xs" onClick={() => void saveCustom()} disabled={!presetName.trim()}>
              Save
            </button>
            <button className="btn-ghost !px-3 !py-1.5 !text-xs" onClick={() => setSaveOpen(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <button className="btn-ghost !py-1.5 !text-xs" onClick={() => setSaveOpen(true)}>
            <Save className="h-3.5 w-3.5" /> Save as preset
          </button>
        )}
      </div>
    </div>
  )
}

export function EqualizerModal(): React.JSX.Element {
  const open = useUI((s) => s.eqOpen)
  const close = (): void => useUI.getState().setPanel('eqOpen', false)
  return (
    <Modal open={open} onClose={close} title={<span className="flex items-center gap-2"><SlidersHorizontal className="h-5 w-5 text-[color:var(--accent)]" aria-hidden="true" /> Equalizer</span>} subtitle="Shape the sound of everything you play" width="max-w-3xl">
      <EqualizerPanel />
    </Modal>
  )
}
