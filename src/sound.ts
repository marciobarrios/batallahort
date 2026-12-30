// Short sounds made from noise and tones, so that there are no files to load.
export class Sound {
  muted = false
  #ctx: AudioContext | undefined
  #noise: AudioBuffer | undefined

  /** Browsers allow sound only after a key or a click, so call this from one. */
  wake() {
    if (!this.#ctx) {
      this.#ctx = new AudioContext()
      const { sampleRate } = this.#ctx
      this.#noise = this.#ctx.createBuffer(1, sampleRate, sampleRate)
      const data = this.#noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    void this.#ctx.resume()
  }

  explode(radius: number) {
    this.#burst(0.25 + radius / 45, 900 + radius * 12, 60, 0.5)
    this.#tone('sine', 130, 32, 0.45, 0.5)
  }
  fire() {
    this.#burst(0.22, 2400, 300, 0.25)
    this.#tone('square', 210, 70, 0.16, 0.08)
  }
  throwVine() { this.#tone('triangle', 300, 900, 0.14, 0.12) }
  hook() { this.#tone('square', 620, 310, 0.07, 0.07) }
  dig() { this.#burst(0.09, 380, 120, 0.2) }
  roll() { this.#tone('triangle', 170, 90, 0.2, 0.25) }
  water() { this.#burst(1.3, 5200, 1800, 0.14) }
  jump() { this.#tone('square', 240, 520, 0.12, 0.05) }
  land() { this.#burst(0.1, 500, 120, 0.25) }
  bounce() { this.#tone('triangle', 420, 210, 0.07, 0.18) }
  splash() { this.#burst(0.5, 700, 2600, 0.22) }
  hurt() { this.#tone('square', 380, 150, 0.18, 0.06) }
  pop() { this.#tone('square', 160, 760, 0.18, 0.07) }
  tick() { this.#tone('square', 880, 880, 0.05, 0.05) }
  turn() {
    this.#tone('triangle', 523, 523, 0.1, 0.12)
    this.#tone('triangle', 784, 784, 0.16, 0.12, 0.1)
  }
  win() { [523, 659, 784, 1047].forEach((f, i) => this.#tone('square', f, f, 0.2, 0.07, i * 0.14)) }

  #tone(type: OscillatorType, from: number, to: number, seconds: number, volume: number, wait = 0) {
    const ctx = this.#ctx
    if (!ctx || this.muted) return
    const at = ctx.currentTime + wait
    const osc = new OscillatorNode(ctx, { type, frequency: from })
    osc.frequency.exponentialRampToValueAtTime(to, at + seconds)
    osc.connect(this.#fade(ctx, at, seconds, volume))
    osc.start(at)
    osc.stop(at + seconds)
  }

  #burst(seconds: number, from: number, to: number, volume: number) {
    const ctx = this.#ctx
    if (!ctx || !this.#noise || this.muted) return
    const at = ctx.currentTime
    const source = new AudioBufferSourceNode(ctx, { buffer: this.#noise, loop: true })
    const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: from })
    filter.frequency.exponentialRampToValueAtTime(to, at + seconds)
    source.connect(filter).connect(this.#fade(ctx, at, seconds, volume))
    source.start(at, Math.random() * 0.5)
    source.stop(at + seconds)
  }

  #fade(ctx: AudioContext, at: number, seconds: number, volume: number) {
    const gain = new GainNode(ctx, { gain: 0 })
    gain.gain.setValueAtTime(volume, at)
    gain.gain.exponentialRampToValueAtTime(0.001, at + seconds)
    gain.connect(ctx.destination)
    return gain
  }
}
