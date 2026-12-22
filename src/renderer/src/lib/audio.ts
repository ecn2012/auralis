import { EQ_FREQUENCIES } from '@shared/eq'

/**
 * Owns the single HTMLAudioElement used for all playback and the Web Audio graph
 * (10-band EQ -> analyser -> output). The graph is created lazily on the first play
 * because browsers require a user gesture before an AudioContext can start.
 */
class AudioEngine {
  readonly audio: HTMLAudioElement
  private ctx: AudioContext | null = null
  private source: MediaElementAudioSourceNode | null = null
  private filters: BiquadFilterNode[] = []
  private analyserNode: AnalyserNode | null = null
  private eqEnabled = false
  private eqBands: number[] = EQ_FREQUENCIES.map(() => 0)

  constructor() {
    this.audio = new Audio()
    this.audio.crossOrigin = 'anonymous'
    this.audio.preload = 'auto'
    this.audio.volume = 0.8
  }

  private initGraph(): void {
    if (this.ctx) return
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!Ctx) return
      this.ctx = new Ctx()
      this.source = this.ctx.createMediaElementSource(this.audio)
      let node: AudioNode = this.source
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
}

export const engine = new AudioEngine()
