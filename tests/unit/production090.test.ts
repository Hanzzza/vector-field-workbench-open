// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { expect, it } from 'vitest'
import type { PlaneAxes, SampleRequest, XY, XYZ } from '../../src/contracts'
import { defaultSettings, fieldDocument } from '../../src/scene/defaults'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { continuePaths } from '../../src/app/continuePaths'
import { flowGeometry } from '../../src/field/flow'
import { lineCache, inViewPart } from '../../src/field/line-cache'
import { sample } from '../../src/field/sample'
import { cameraAt, firstKeys, anchorShot, type CameraPath } from '../../src/render/camera-motion'
import { mp4, webm } from '../../src/platform/video-container'

const axis = { min: -1, max: 1, count: 17 }
const axes: PlaneAxes = [axis, axis]
function request(p = '1', q = '0'): SampleRequest {
  const { programs } = compileField(analyze(fieldDocument(p, q, '')))
  return {
    id: 1,
    axes,
    programs,
    environment: { time: 2, values: {}, definitions: [] },
    flow: { ...defaultSettings().flow, mode: 'grid', seeds: [{ x: 0, y: 0, time: 1 }] },
  }
}
const signal = () => new AbortController().signal
it('extends an existing seed in the exact frozen field, without touching the screen or losing its time', async () => {
  const req = request('1', 't-1')
  const batch = sample(req)
  batch.flow = flowGeometry(req)!
  const before = structuredClone(batch.flow)
  const result = await continuePaths(
    { ...req, batch, seeds: req.flow!.seeds, env: req.environment },
    signal(),
  )
  expect(result.extended).toBe(1)
  expect(result.unresolved).toBe(0)
  expect(batch.flow).toEqual(before)
  const path = result.batch.flow!.lines[0]
  expect(path.points[0][0]).toBeLessThan(-2)
  expect(path.points.at(-1)![0]).toBeGreaterThan(2)
  expect(path.points.every((p) => p[1] === 0)).toBe(true)
  expect(result.batch.flow!.times).toEqual([1])
  const controller = new AbortController()
  controller.abort()
  await expect(continuePaths({ ...req, batch }, controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  })
})
it('does not bridge a singularity or replace a closed trajectory with an unrelated seed', async () => {
  const req = request('sqrt(1.3-x)', '0')
  const batch = sample(req)
  batch.flow = flowGeometry(req)!
  const result = await continuePaths({ ...req, batch, seeds: req.flow!.seeds }, signal())
  const points = result.batch.flow!.lines[0].points
  expect(points.at(-1)![0]).toBeCloseTo(1.3, 3)
  expect(points.every(([x]) => x <= 1.3)).toBe(true)
  const closed = request('-y', 'x')
  closed.flow!.seeds = [{ x: 0.4, y: 0, time: 1 }]
  batch.flow = flowGeometry(closed)!
  const keep = await continuePaths({ ...closed, batch }, signal())
  expect(keep.extended).toBe(0)
  expect(keep.batch.flow!.lines[0]).toBe(batch.flow.lines[0])
})
it('reconstructs optical anchors and 3D curves outside the sampling box', async () => {
  const req = request(),
    batch = sample(req)
  batch.lightPaths = Float64Array.of(3, -0.5, 0, 1, 0, 0, 1, 0.5, 0, 1)
  batch.lightSeeds = Float64Array.of(34, 0.5)
  const glow = await continuePaths({ ...req, batch }, signal())
  expect(glow.batch.lightSeeds![0]).toBe(34)
  expect(glow.batch.lightSeeds![1]).toBeGreaterThan(2)
  const rays = glow.batch.lightPaths!
  expect(rays.length).toBe(rays[0] * 3 + 1)
  expect(rays[1]).toBeLessThan(-2)
  expect(rays.at(-3)).toBeGreaterThan(2)
  const anchor: XYZ = [0, 0, 0]
  const line = { points: [anchor], anchor, stops: [] }
  const three: SampleRequest = {
    ...req,
    axes: [axis, axis, axis],
    programs: [req.programs[1], req.programs[1], req.programs[0]],
  }
  const result = await continuePaths(
    {
      ...three,
      batch: { ...sample(three), global3: [{ ...line, magnitudes: Float64Array.of(1) }], lines3: [line] },
    },
    signal(),
  )
  expect(result.extended).toBe(2)
  expect(result.batch.global3![0].points[0][2]).toBeLessThan(-1.5)
  expect(result.batch.lines3![0].points.at(-1)![2]).toBeGreaterThan(1.5)
})
it('camera sheets are reused only for identical field state and true interior paths', () => {
  const req = request()
  req.flow!.mode = 'densityB'
  req.visibleAxes = axes
  const cache = lineCache()
  const field = flowGeometry(req)!
  cache(req, 1)!.remember(field)
  expect(cache(req, 1)!.hit).toBe(field)
  const inner = { min: -0.8, max: 0.8, count: 17 }
  const crop: PlaneAxes = [inner, inner]
  expect(cache({ ...req, visibleAxes: crop }, 1)?.previous).toBe(field.lines)
  expect(cache({ ...req, visibleAxes: crop }, 1)?.hit).toBeUndefined()
  const anchor: XY = [0, 0]
  const points: XY[] = [[-1, 0], [-0.5, 0], anchor, [0.5, 0], [1, 0]]
  const path = {
    anchor,
    points,
    closed: false,
    magnitudes: [1, 1, 1, 1, 1],
    stops: ['boundary' as const, 'boundary' as const],
  }
  expect(inViewPart(path, axes, axes)).toBeUndefined()
  expect(inViewPart(path, axes, crop)).toBe(path)
  for (const change of [
    { environment: { ...req.environment!, time: 3 } },
    { flow: { ...req.flow!, randomSeed: 4 } },
    { environment: { ...req.environment!, values: { x: 2 } } },
    { frozenM: 9 },
  ]) {
    cache(req, 1)!.remember(field)
    expect(cache({ ...req, ...change }, 1)?.previous).toBeUndefined()
  }
  cache(req, 1)!.remember(field)
  expect(cache(req, 2)!.hit).toBeUndefined()
})
it('honours timed camera keys, continuous tangents, non-overshoot and a full 360 degree path', () => {
  const keys = firstKeys()
  const path: CameraPath = { move: 'custom', keys }
  keys[1].at = 0.32
  keys[2].yaw = 360
  keys[1].x = -0.4
  keys[2].y = 0.1
  expect(cameraAt(path, 0)).toEqual(anchorShot)
  for (const { at, ...pose } of keys) expect(cameraAt(path, at)).toEqual(pose)
  const eps = 1e-5
  const before = cameraAt(path, 0.32 - eps),
    after = cameraAt(path, 0.32 + eps)
  for (const attr of ['x', 'y', 'pitch', 'yaw', 'zoom'] as const) {
    expect((after[attr] - keys[1][attr]) / eps).toBeCloseTo((keys[1][attr] - before[attr]) / eps, 1)
  }
  const trace = Array.from({ length: 301 }, (_, i) => cameraAt(path, i / 300))
  expect(
    trace.every(
      ({ x, y, yaw, zoom, pitch }) =>
        x >= -0.4 &&
        x <= 0 &&
        y >= 0 &&
        y <= 0.1 &&
        yaw >= 0 &&
        yaw <= 360 &&
        zoom >= 1 &&
        zoom <= 1.24 &&
        pitch >= -4 &&
        pitch <= 18,
    ),
  ).toBe(true)
  expect(cameraAt({ ...path, move: 'orbit' }, 1).yaw).toBe(360)
  expect(cameraAt({ ...path, move: 'push' }, 1).zoom).toBeCloseTo(1.65, 6)
  expect(cameraAt({ ...path, move: 'fixed' }, 0.4)).toEqual(anchorShot)
})
it('writes a seekable fast-start MP4 and indexed WebM with 60-fps presentation times', async () => {
  const size = { width: 640, height: 360, fps: 60 }
  const packets = Array.from({ length: 240 }, (_, i) => ({
    data: Uint8Array.of(i, i % 2, 0, 1),
    key: i % 120 === 0,
    timestamp: Math.round((i * 1e6) / 60),
  }))
  const movie = Buffer.from(await mp4(packets, Uint8Array.of(1, 66, 0, 31), size).arrayBuffer())
  expect(movie.indexOf('moov')).toBeLessThan(movie.indexOf('mdat'))
  expect(movie.readUInt32BE(movie.indexOf('stco') + 12)).toBe(movie.indexOf('mdat') + 4)
  expect(movie.readUInt32BE(movie.indexOf('stts') + 12)).toBe(240)
  expect(movie.readUInt32BE(movie.indexOf('stss') + 8)).toBe(2)
  expect(movie.readUInt32BE(movie.indexOf('mdhd') + 16)).toBe(60000)
  expect(movie.readUInt32BE(movie.indexOf('mdhd') + 20)).toBe(240000)
  const web = Buffer.from(await webm(packets, 'V_VP9', size).arrayBuffer())
  expect(web.readUInt32BE(0)).toBe(0x1a45dfa3)
  expect(web.includes('V_VP9')).toBe(true)
  expect(web.indexOf(Buffer.from('1c53bb6b', 'hex'))).toBeGreaterThan(
    web.indexOf(Buffer.from('1f43b675', 'hex')),
  )
})
