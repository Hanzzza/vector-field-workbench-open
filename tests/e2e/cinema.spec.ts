// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { expect, test, type Page } from '@playwright/test'
import { bytes, download, openStudio, preset, trackWorkers } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1440, height: 900 } })
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const setup = async (p: Page, name: string, mode: string) => {
  await p.goto('/?lang=zh#workbench')
  await preset(p, name)
  await p.getByRole('radio', { name: mode, exact: true }).check()
  if (mode === '光迹' && !name.startsWith('三维')) await p.locator('canvas[data-rays]').waitFor()
  else await p.locator('[data-stage=refined]').waitFor()
}

for (const [name, mode] of [
  ['鞍点', '流线'],
  ['鞍点', '光迹'],
  ['三维电偶极子', '光迹'],
]) {
  test('continuation is isolated from the live view • ' + name + ' ' + mode, async ({ page: p }) => {
    test.setTimeout(90000)
    await trackWorkers(p)
    await setup(p, name, mode)
    const canvas = p.locator('canvas[data-drawn-revision]').first()
    const revision = await canvas.getAttribute('data-drawn-revision')
    const sent = await p.locator('html').getAttribute('data-sent')
    const broken: string[] = []
    p.on('requestfailed', (r) => {
      if (r.resourceType() === 'image' && r.url().startsWith('blob:'))
        broken.push(r.failure()?.errorText ?? 'failed')
    })
    const studio = await openStudio(p, 'SVG', false)
    const proof = studio.getByAltText('SVG 实际导出效果')
    const loaded = () => proof.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)
    await expect.poll(loaded).toBe(true)
    const original = await proof.getAttribute('src')
    await studio.getByLabel('补全流线与光迹').check()
    const counts = studio.locator('[data-extended]')
    await expect(counts).toBeVisible()
    const extended = Number(await counts.getAttribute('data-extended'))
    expect(extended).toBeGreaterThan(3)
    await expect(proof).not.toHaveAttribute('src', original!)
    await expect(proof).toBeVisible()
    await expect.poll(loaded).toBe(true)
    expect(broken).toEqual([])
    const svg = (await bytes(await download(p, '导出 SVG'))).toString()
    expect(svg).not.toMatch(/<image\b|data:image|foreignObject|\bNaN\b|\bInfinity\b/)
    expect(svg).toContain('<path')
    await expect(canvas).toHaveAttribute('data-drawn-revision', revision!)
    await expect(p.locator('html')).toHaveAttribute('data-sent', sent!)
    const reopened = await openStudio(p, 'PNG', false)
    const normal = reopened.getByLabel('补全流线与光迹')
    await expect(normal).not.toBeChecked()
    await normal.check()
    await expect(counts).toBeVisible()
    await button(p, '1280').click()
    const png = await bytes(await download(p, '导出 PNG'))
    expect(png.readUInt32BE(16)).toBe(1280)
    expect(png.byteLength).toBeGreaterThan(20000)
    await expect(canvas).toHaveAttribute('data-drawn-revision', revision!)
    console.log('V09_EXTENSION', JSON.stringify({ name, mode, extended, svg: svg.length, png: png.length }))
  })
}

test('keyframed camera footage actually decodes, seeks and cancels without changing the scene', async ({
  page: p,
}) => {
  test.setTimeout(115000)
  await trackWorkers(p)
  await setup(p, '三维螺旋场', '全局流线')
  const sent = await p.locator('html').getAttribute('data-sent')
  const view = p.locator('canvas[data-ribbons]')
  const before = await view.screenshot()
  await p.locator('.export-top').click()
  const tab = (kind: string) => p.locator('.formats button', { hasText: kind }).click()
  await tab('MP4')
  for (const name of ['640', '2 秒', '60 fps', '自定义', '插入关键帧']) await button(p, name).click()
  const pose = p.getByLabel('水平角', { exact: true })
  const at = p.getByLabel('关键帧时刻', { exact: true })
  await expect(at).toHaveValue('25')
  await at.press('ArrowRight')
  await expect(at).toHaveValue('26')
  const track = (await p.locator('.key-track').boundingBox())!
  const jewel = p.locator('.key-track [data-selected=true]')
  const diamond = (await jewel.boundingBox())!
  await p.mouse.move(diamond.x + diamond.width / 2, diamond.y + diamond.height / 2)
  await p.mouse.down()
  await p.mouse.move(track.x + track.width * 0.32, diamond.y + diamond.height / 2, { steps: 5 })
  await p.mouse.up()
  await expect(at).toHaveValue('32')
  const old = await pose.inputValue()
  const box = (await p.locator('.proof canvas').boundingBox())!
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width / 2 + 84, box.y + box.height / 2 + 30, { steps: 5 })
  await p.mouse.up()
  await expect(pose).not.toHaveValue(old)
  await button(p, '播放运镜预览').click()
  const time = p.getByLabel('运镜预览时间')
  const start = await time.inputValue()
  await expect.poll(() => time.inputValue()).not.toBe(start)
  await button(p, '暂停运镜预览').click()
  const save = async (kind: string) => {
    const ready = p.waitForEvent('download', { timeout: 40000 })
    await button(p, '导出 ' + kind).click()
    const file = await ready
    expect(file.suggestedFilename()).toMatch(new RegExp('[.]' + kind.toLowerCase() + '$'))
    return bytes(file)
  }
  for (const kind of ['MP4', 'WebM']) {
    if (kind === 'WebM') {
      await tab(kind)
      await button(p, '12 fps').click()
    }
    const file = await save(kind)
    if (kind === 'MP4') {
      expect(file.indexOf('stsz')).toBeGreaterThan(0)
      expect(file.readUInt32BE(file.indexOf('stsz') + 12)).toBe(120)
      expect(file.indexOf('moov')).toBeLessThan(file.indexOf('mdat'))
    } else expect(file.readUInt32BE(0)).toBe(0x1a45dfa3)
    const decoded = await p.evaluate(
      async ({ raw, kind }) => {
        const array = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
        const file = new Blob([array], { type: 'video/' + kind.toLowerCase() })
        const movie = document.createElement('video')
        movie.muted = true
        movie.playsInline = true
        const event = (name: string) =>
          new Promise<void>((ok, fail) => {
            const id = setTimeout(() => fail(Error(name + ' timeout')), 6500)
            movie.addEventListener(
              name,
              () => {
                clearTimeout(id)
                ok()
              },
              { once: true },
            )
            movie.onerror = () => fail(Error(movie.error?.message ?? 'movie error'))
          })
        const loaded = event('loadedmetadata')
        movie.src = URL.createObjectURL(file)
        try {
          await loaded
          const frame = document.createElement('canvas')
          frame.width = 160
          frame.height = 100
          const ctx = frame.getContext('2d', { willReadFrequently: true })!
          const read = async (t: number) => {
            const done = event('seeked')
            movie.currentTime = t
            await done
            ctx.drawImage(movie, 0, 0, 160, 100)
            return ctx.getImageData(0, 10, 160, 80).data
          }
          const a = await read(0.04),
            b = await read(1.32)
          let changed = 0
          for (let i = 0; i < a.length; i += 4)
            if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 28)
              changed++
          return { seconds: movie.duration, width: movie.videoWidth, height: movie.videoHeight, changed }
        } finally {
          URL.revokeObjectURL(movie.src)
          movie.removeAttribute('src')
          movie.load()
        }
      },
      { raw: file.toString('base64'), kind },
    )
    console.log('V09_VIDEO', JSON.stringify({ kind, bytes: file.length, ...decoded }))
    expect(decoded.width).toBe(640)
    expect(decoded.seconds).toBeCloseTo(2, 1)
    expect(decoded.changed).toBeGreaterThan(120)
  }
  let downloads = 0
  p.on('download', () => downloads++)
  await button(p, '15 秒').click()
  await button(p, '60 fps').click()
  await button(p, '导出 WebM').click()
  await button(p, '取消生成').click()
  await expect(button(p, '导出 WebM')).toBeEnabled()
  await button(p, '关闭导出').click()
  expect(downloads).toBe(0)
  await expect(p.locator('html')).toHaveAttribute('data-sent', sent!)
  expect(before.equals(await view.screenshot())).toBe(true)
})

// Count the actual EBML video blocks. The nominal duration alone can still be
// correct when an encoder drops the second or third frame after a keyframe.
function sampleTimes(file: Buffer) {
  const times: number[] = []
  let pos = 0
  function read(keep: boolean) {
    const n = Math.clz32(file[pos]) - 23
    if (n < 1 || n > 5) throw Error('Bad EBML size')
    const value = file.readUIntBE(pos, n)
    pos += n
    return keep ? value : value - 2 ** (n * 7)
  }
  function scan(end: number) {
    let start = 0
    while (pos < end) {
      const tag = read(true),
        n = read(false),
        next = pos + n
      if (next > end) throw Error('Truncated EBML element')
      if (tag === 0x18538067 || tag === 0x1f43b675) scan(next)
      if (tag === 0xe7) start = file.readUIntBE(pos, n)
      if (tag === 0xa3) times.push(start + file.readInt16BE(pos + 1))
      pos = next
    }
  }
  scan(file.length)
  return times
}

test('dense particle footage retains every WebM frame at 1280 px and 60 fps', async ({ page: p }) => {
  test.setTimeout(90000)
  await p.goto('/?lang=zh#workbench')
  await preset(p, '三维螺旋场')
  await p.getByRole('radio', { name: '流动粒子', exact: true }).check()
  await expect
    .poll(async () =>
      Number(await p.locator('canvas[data-tail-segments]').getAttribute('data-tail-segments')),
    )
    .toBeGreaterThan(10000)
  await p.locator('.export-top').click()
  await p.locator('.formats button').filter({ hasText: 'WebM' }).click()
  for (const name of ['1280', '60 fps', '2 秒', '推进']) await button(p, name).click()
  await p.getByLabel(/纯画面/).check()
  const result = p.waitForEvent('download', { timeout: 65000 })
  await button(p, '导出 WebM').click()
  const movie = await bytes(await result)
  const times = sampleTimes(movie)
  expect(times).toEqual(Array.from({ length: 120 }, (_, i) => Math.round((i * 1000) / 60)))
  console.log(
    'V09_WEBM',
    JSON.stringify({
      width: 1280,
      frames: times.length,
      bytes: movie.length,
      codec: movie.includes('V_VP8') ? 'VP8' : 'VP9',
    }),
  )
})
