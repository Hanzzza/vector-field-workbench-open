// The integrator has one owner. During export its clock advances by logical
// frame time, irrespective of encoding latency or display refresh rate.
export class ParticleClock {
  private raf = 0
  private previous = performance.now()
  private recording = false
  private stopped = false
  constructor(
    private paint: (dt: number) => void,
    private playing: boolean,
    readonly composite?: (ctx: CanvasRenderingContext2D) => void,
  ) {}

  private tick = (now: number) => {
    this.paint(Math.max(0.001, Math.min(0.05, (now - this.previous) / 1000)))
    this.previous = now
    if (this.playing) this.start()
  }
  start() {
    this.raf = requestAnimationFrame(this.tick)
  }
  stop() {
    this.stopped = true
    cancelAnimationFrame(this.raf)
  }
  record() {
    if (this.stopped || this.recording || !this.playing) throw Error('粒子播放已中断，请重新导出。')
    this.recording = true
    cancelAnimationFrame(this.raf)
    return {
      advance: (dt: number) => {
        if (this.stopped || !this.recording) throw Error('粒子播放已中断，请重新导出。')
        const steps = Math.max(1, Math.ceil(dt * 60 - 1e-8))
        for (let i = 0; i < steps; i++) this.paint(dt / steps)
      },
      release: () => {
        if (!this.recording) return
        this.recording = false
        this.previous = performance.now()
        if (!this.stopped) this.start()
      },
    }
  }
}
