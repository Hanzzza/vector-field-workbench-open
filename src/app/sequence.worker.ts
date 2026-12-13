// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { PoolCommand, PoolReply, SequenceScale, SequenceSpec } from '../contracts'
import { exactVelocity } from '../field/velocity'
import { frameTime, sequenceEvaluator, sequenceScale } from '../field/sequence'
import { frameTransfer, packFrame } from '../workers/frame-storage'

let spec: SequenceSpec, compute: ReturnType<typeof sequenceEvaluator>
let scale: SequenceScale | undefined
const reply = (msg: PoolReply, transfer: Transferable[] = []) => self.postMessage(msg, { transfer })
self.onmessage = ({ data }: MessageEvent<PoolCommand>) => {
  try {
    if (data.kind === 'init') {
      spec = data.spec
      scale = undefined
      const velocity = exactVelocity(spec.request.programs, spec.request.environment)
      compute = sequenceEvaluator(spec, velocity)
      if (data.calibrate) reply({ kind: 'scale', scale: sequenceScale(spec, velocity) })
      return
    }
    scale ??= data.scale
    if (!scale) throw Error('参考标尺缺失。')
    const frame = packFrame(compute(data.index, scale), frameTime(spec.interval, spec.count, data.index))
    reply({ kind: 'frame', index: data.index, frame }, frameTransfer(frame))
  } catch (e) {
    reply({ kind: 'error', message: e instanceof Error ? e.message : '预计算失败' })
  }
}
