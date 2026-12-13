// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { GIFEncoder, quantize, applyPalette, type Palette } from 'gifenc'
import { AnimatedPNG } from './animated-png'
import type { MovieInput, MovieReply } from '../contracts/movie'
import { frameDelay } from '../field/frame-delay'

let gif: ReturnType<typeof GIFEncoder> | undefined,
  globalPalette: Palette | undefined,
  palette: Palette | undefined,
  apng: AnimatedPNG | undefined
// An initially empty domain can acquire data halfway through playback.
// Keep a stable palette until it loses a distinct group of pixels.
function missingInk(pixels: Uint8Array, indices: Uint8Array, table: Palette) {
  let misses = 0
  const tolerance = table.length < 16 ? 12 : 36
  for (let i = 0; i < indices.length; i++) {
    const rgb = table[indices[i]]
    const r = pixels[4 * i] - rgb[0]
    const g = pixels[4 * i + 1] - rgb[1]
    const b = pixels[4 * i + 2] - rgb[2]
    if (r * r + g * g + b * b > tolerance * tolerance && ++misses >= 4) return true
  }
  return false
}
const parts: Blob[] = []
const reply = (data: MovieReply) => self.postMessage(data)
self.onmessage = async ({ data }: MessageEvent<MovieInput>) => {
  const { format, index, next, frames, width, height, seconds } = data
  try {
    const rgba = new Uint8Array(data.pixels),
      done = next
    let file: Blob | undefined
    if (format === 'GIF') {
      gif ??= GIFEncoder()
      globalPalette ??= quantize(rgba, 256, { format: 'rgb565' })
      palette ??= globalPalette
      let indices = applyPalette(rgba, palette, 'rgb565')
      if (index > 0 && missingInk(rgba, indices, palette)) {
        palette = quantize(rgba, 256, { format: 'rgb565' })
        indices = applyPalette(rgba, palette, 'rgb565')
      }
      gif.writeFrame(indices, width, height, {
        // GIF local tables apply to a single image only.
        palette: index === 0 || palette !== globalPalette ? palette : undefined,
        delay: 10 * frameDelay(index, frames, seconds, 100, next),
        repeat: 0,
      })
      // Keep the global palette/header state, recycle only the frame buffer.
      if (done === frames) gif.finish()
      parts.push(new Blob([gif.bytesView().slice()]))
      gif.stream.reset()
      if (done === frames) file = new Blob(parts, { type: 'image/gif' })
    } else {
      apng ??= new AnimatedPNG(width, height, frames)
      // APNG supports rational durations. Even 60 Hz needs no rounded ms.
      if (Number.isInteger(seconds) && frames <= 65535 && seconds * (next - index) <= 65535)
        await apng.append(rgba, seconds * (next - index), frames)
      else await apng.append(rgba, frameDelay(index, frames, seconds, 1000, next))
      if (done === frames) file = apng.finish()
    }
    reply({ done, file })
  } catch (e) {
    reply({ done: index, error: (e as Error).message })
  }
}
