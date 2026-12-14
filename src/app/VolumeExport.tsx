// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { ui } from '../platform/messages'
import type { VolumeView } from '../render/volume-view'
import type { VolumeFigure } from '../render/volume-figure'
import { cameraAt, type CameraPath } from '../render/camera-motion'
import { rasterPng, vectorFile } from '../platform/files'
import { ExportStudio } from './ExportStudio'

export function VolumeExport({
  time,
  view,
  id,
  stale,
  previewLines,
  luminous,
  particles,
  lightSpeed,
  live,
  extend,
}: {
  luminous: boolean
  particles: boolean
  lightSpeed: number
  live: boolean
  time?: number
  view: () => VolumeView | null
  id: number
  previewLines: boolean
  stale: boolean
  extend?: (signal: AbortSignal) => Promise<{ figure: VolumeFigure; extended: number; unresolved: number }>
}) {
  function engine() {
    const v = view()
    if (!v) throw Error(ui('三维视图尚未就绪'))
    return v
  }
  const action = live ? 'live' : particles ? 'particles' : luminous ? 'light' : 'orbit'
  function movie(clean: boolean, fixedPhase?: number, route?: CameraPath, figure?: VolumeFigure) {
    const v = engine()
    const start = v.lightPhase
    return (canvas: HTMLCanvasElement, p: number) => {
      const draw = () =>
        v.capture(
          canvas,
          action === 'light' ? start + p : fixedPhase,
          route && route.move !== 'fixed' ? cameraAt(route, p) : undefined,
          clean,
        )
      if (figure) v.withPrint(figure, draw)
      else draw()
    }
  }
  function freezeVector(_moving: boolean, figure?: VolumeFigure) {
    const project = engine().freezeProjection(figure)
    return (w: number, h: number) => vectorFile(project(w, h), time)
  }
  function raster(w: number, h: number, clean = false, refined = false, figure?: VolumeFigure) {
    const v = engine()
    return rasterPng(w, h, refined, (width, height) => {
      const draw = () => v.png(width, height, clean)
      return figure ? v.withPrint(figure, draw) : draw()
    })
  }
  const prepare =
    extend &&
    (async (signal: AbortSignal) => {
      const { figure, extended, unresolved } = await extend(signal)
      const v = engine()
      return {
        id,
        extended,
        unresolved,
        movie: (clean: boolean, phase?: number, route?: CameraPath) => movie(clean, phase, route, figure),
        preview: (out: HTMLCanvasElement, _phase: number, clean = false) =>
          v.withPrint(figure, () => v.capture(out, undefined, undefined, clean)),
        freezeVector: (moving: boolean) => freezeVector(moving, figure),
        raster: (w: number, h: number, clean: boolean, refined: boolean) =>
          raster(w, h, clean, refined, figure),
      }
    })
  return (
    <ExportStudio
      spatial
      prepare={prepare}
      releasePrint={() => view()?.releasePrint()}
      ratio={() => view()?.aspect || 1.5}
      action={action}
      clock={particles ? () => engine().particleClock : undefined}
      lightClock={luminous ? () => ({ start: engine().lightPhase, speed: lightSpeed }) : undefined}
      pending={previewLines}
      id={id}
      stale={stale}
      raster={raster}
      freezeVector={freezeVector}
      clean
      beginMovie={(w, h) => engine().beginMovie(w, h)}
      preview={(out, _phase, clean) => engine().capture(out, undefined, undefined, clean)}
      movie={movie}
    />
  )
}
