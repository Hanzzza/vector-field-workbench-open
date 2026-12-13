import type { SampleRequest, WorkerReply } from '../contracts'

/** Keep at most one active computation and one replaceable pending request. */
export class LatestSampler {
  private active?: number
  private pending?: SampleRequest
  private current = -1

  constructor(private send: (request: SampleRequest) => void, private accept: (reply: WorkerReply) => void) {}

  invalidate(revision: number) {
    this.current = revision
    this.pending = undefined
  }

  submit(request: SampleRequest) {
    this.invalidate(request.id)
    if (this.active !== undefined) this.pending = request
    else this.start(request)
  }

  receive(reply: WorkerReply) {
    if (reply.id !== this.active) return
    this.active = undefined
    if (reply.id === this.current) this.accept(reply)
    if (this.pending) {
      const next = this.pending
      this.pending = undefined
      this.start(next)
    }
  }

  private start(request: SampleRequest) {
    this.active = request.id
    this.send(request)
  }
}
