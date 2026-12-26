import { EQ_FREQUENCIES } from '@shared/eq'
import { DEFAULT_OUTPUT_DEVICE } from '@shared/player-extra'

/**
 * Owns the audio elements and the Web Audio graph:
 *   10-band EQ -> analyser -> output
 *
 * `audio` is the main element used for normal playback. `other` is a second element used
 * only for crossfades: the outgoing track plays on one element while the incoming track
 * starts on the other. Both feed the same EQ and analyser, so the equaliser applies to
 * both tracks during a crossfade and the visualiser keeps working.
 *
 * The graph is created lazily on the first play because browsers require a user gesture
 * before an AudioContext can start.
 */
class AudioEngine {
  readonly audio: HTMLAudioElement
  readonly other: HTMLAudioElement
  /** True while `other` is the element that plays the current track. */
  private usingOther = false
  private ctx: AudioContext | null = null
  private source: MediaElementAudioSourceNode | null = null
  private otherSource: MediaElementAudioSourceNode | null = null
  private filters: BiquadFilterNode[] = []
  private analyserNode: AnalyserNode | null = null
  private eqEnabled = false
  private eqBands: number[] = EQ_FREQUENCIES.map(() => 0)
  private outputId = DEFAULT_OUTPUT_DEVICE
  private volumeBeforeMute = 0.8
  /** True while the player fades one element into the other; the fade owns both element levels. */
  private fadeActive = false
  private listeners = new Set<() => void>()
  /** False when the Web Audio graph could not be created; volume still works on the element. */
  graphAvailable = true

  constructor() {
    this.audio = new Audio()
    this.other = new Audio()
    for (const el of [this.audio, this.other]) {
      el.crossOrigin = 'anonymous'
      el.preload = 'auto'
      el.volume = 0.8
    }
  }

  /** The element that currently plays the live track. */
  get active(): HTMLAudioElement {
    return this.usingOther ? this.other : this.audio
  }

  /** The element that is not playing the live track (used for the incoming crossfade track). */
  get inactive(): HTMLAudioElement {
    return this.usingOther ? this.audio : this.other
  }

  /** Make the other element the live one (after a crossfade hand-over). */
  swap(): void {
    this.usingOther = !this.usingOther
  }

  onOutputChange(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private notifyOutput(): void {
    for (const cb of this.listeners) {
      try {
        cb()
      } catch {}
    }
  }

  /** Connect both elements to the Web Audio graph (idempotent). */
  initGraph(): void {
    if (this.ctx) return
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!Ctx) {
        this.graphAvailable = false
        return
      }
      this.ctx = new Ctx()
      this.source = this.ctx.createMediaElementSource(this.audio)
      this.otherSource = this.ctx.createMediaElementSource(this.other)
      const input = this.ctx.createGain()
      this.source.connect(input)
      this.otherSource.connect(input)
      let node: AudioNode = input
      for (let i = 0; i < EQ_FREQUENCIES.length; i++) {
        const filter = this.ctx.createBiquadFilter()
        filter.type = i === 0 ? 'lowshelf' : i === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking'
        filter.frequency.value = EQ_FREQUENCIES[i]
        filter.Q.value = 1.1
        filter.gain.value = 0
        node.connect(filter)
        node = filter
        this.filters.push(filter)
      }
      this.analyserNode = this.ctx.createAnalyser()
      this.analyserNode.fftSize = 512
      this.analyserNode.smoothingTimeConstant = 0.82
      node.connect(this.analyserNode)
      this.analyserNode.connect(this.ctx.destination)
      this.applyEq()
    } catch (err) {
      this.graphAvailable = false
      console.warn('[audio] Web Audio graph could not be created; playback continues without EQ/visualiser', err)
    }
  }

  async resumeContext(): Promise<void> {
    this.initGraph()
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume()
      } catch {}
    }
  }

  /** Current context state, for diagnostics and tests. */
  get contextState(): string {
    return this.ctx ? this.ctx.state : 'none'
  }

  setEqEnabled(enabled: boolean): void {
    this.eqEnabled = enabled
    this.applyEq()
  }

  setEqBands(bands: number[]): void {
    this.eqBands = bands
    this.applyEq()
  }

  private applyEq(): void {
    this.filters.forEach((filter, i) => {
      filter.gain.value = this.eqEnabled ? (this.eqBands[i] ?? 0) : 0
    })
  }

  getAnalyser(): AnalyserNode | null {
    return this.analyserNode
  }

  getSpectrum(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyserNode) return false
    this.analyserNode.getByteFrequencyData(target)
    return true
  }

  getWaveform(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyserNode) return false
    this.analyserNode.getByteTimeDomainData(target)
    return true
  }

  // ---------- Volume & mute (applied to both elements, so crossfades and device switches keep the level) ----------

  /**
   * Sets the playback volume (0..1) and mute state. A volume above zero also un-mutes.
   * While a crossfade runs, the fade controller owns both element levels, so only the
   * mute flags are applied here; the player picks the new level up when the fade ends.
   */
  setVolume(volume: number, muted: boolean): void {
    const v = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0))
    if (v > 0) this.volumeBeforeMute = v
    this.audio.muted = muted
    this.other.muted = muted
    if (this.fadeActive) return
    this.audio.volume = v
    this.other.volume = v
  }

  /** Tells the engine that a fade is running (or finished), so setVolume does not overwrite fade levels. */
  setFadeActive(active: boolean): void {
    this.fadeActive = active
  }

  getOutputDevice(): string {
    return this.outputId
  }

  /** True when this Chromium build allows choosing an audio output device. */
  canSelectOutput(): boolean {
    return typeof (this.audio as unknown as { setSinkId?: unknown }).setSinkId === 'function'
  }

  /**
   * Lists audio output devices. Labels are only available after microphone/audio permission
   * is granted; without labels the devices get numbered names.
   */
  async listOutputs(): Promise<Array<{ deviceId: string; label: string; kind: 'audiooutput' }>> {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      return devices.map((d) => ({ deviceId: d.deviceId, label: d.label, kind: d.kind as 'audiooutput' }))
    } catch {
      return []
    }
  }

  /**
   * Routes both audio elements to an output device. Returns true on success.
   * "default" returns to the system output. An unavailable device returns false and
   * playback stays on the current (or default) output.
   */
  async setOutputDevice(deviceId: string): Promise<boolean> {
    const id = deviceId || DEFAULT_OUTPUT_DEVICE
    const choose = async (el: HTMLAudioElement): Promise<void> => {
      const setSinkId = (el as unknown as { setSinkId?: (id: string) => Promise<void> }).setSinkId
      if (typeof setSinkId !== 'function') throw new Error('unsupported')
      await setSinkId.call(el, id)
    }
    try {
      if (id !== DEFAULT_OUTPUT_DEVICE) {
        const devices = await navigator.mediaDevices.enumerateDevices()
        if (!devices.some((d) => d.kind === 'audiooutput' && d.deviceId === id)) return false
      }
    } catch {
      return false
    }
    try {
      await choose(this.audio)
      try {
        await choose(this.other)
      } catch {
        // The other element may not be attached yet; the active one is what matters.
      }
      this.outputId = id
      this.notifyOutput()
      return true
    } catch (err) {
      console.warn('[audio] could not switch output device', err)
      return false
    }
  }
}

export const engine = new AudioEngine()
