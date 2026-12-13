import type { RefineControl } from '../contracts'

/** An unchanged world-space computation can pause across camera gestures.
 * A ticket invalidates even a completion already travelling from the worker. */
export class RefinementGate {
  private job?: { id: number; ticket: number; running: boolean; held: boolean }
  private timer?: ReturnType<typeof setTimeout>
  constructor(
    private send: (control: RefineControl) => void,
    private idleMs = 120,
  ) {}

  begin(id: number, held: boolean) {
    this.discard()
    this.job = { id, ticket: 0, running: false, held }
    this.activity()
  }
  activity() {
    const job = this.job
    if (!job || job.held) return
    clearTimeout(this.timer)
    job.ticket++
    if (job.running) {
      this.send({ control: 'pause', id: job.id, ticket: job.ticket })
      job.running = false
    }
    this.timer = setTimeout(() => {
      job.running = true
      this.send({ control: 'resume', id: job.id, ticket: job.ticket })
    }, this.idleMs)
  }
  finish(id: number, ticket: number) {
    if (!this.job?.running || this.job.id !== id || this.job.ticket !== ticket) return false
    this.send({ control: 'discard', id, ticket })
    this.job = undefined
    return true
  }
  discard() {
    clearTimeout(this.timer)
    if (this.job) this.send({ control: 'discard', id: this.job.id, ticket: this.job.ticket })
    this.job = undefined
  }
}
