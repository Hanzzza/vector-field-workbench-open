// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { continueLines, type Continuation } from '../field/complete-lines'

// Work in bounded slices. The scientific frame is held by reference, so
// large scalar grids, packed particle buffers and overlays are never cloned.
export async function continuePaths(data: Continuation, signal: AbortSignal) {
  const job = continueLines(data)
  let deadline = performance.now() + 6
  for (;;) {
    signal.throwIfAborted()
    const step = job.next()
    if (step.done) return step.value
    if (performance.now() > deadline) {
      await new Promise((resolve) => setTimeout(resolve, 4))
      deadline = performance.now() + 6
    }
  }
}
