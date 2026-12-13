import { expect, it, vi } from 'vitest'
import { DocumentHistory } from '../../src/app/history'
import { parse } from '../../src/math/language/parse'
import { LatestSampler } from '../../src/workers/latest'
import { grid } from '../../src/field/sample'
import type { SampleRequest } from '../../src/contracts'
import { brokenFraction, fixedFraction } from '../fixtures/fields'

it('源码修复、还原原文、单调修订号与过期修复拒绝', () => {
  const h = new DocumentHistory()
  h.commit(0, { P: brokenFraction })
  const parsed = parse(brokenFraction)
  if (parsed.ok || !parsed.diagnostic.fix) throw new Error('缺少修复')
  const fix = parsed.diagnostic.fix
  expect(h.repair('P',1,fix)).toBe(true)
  expect(h.snapshot().draft.P.text).toBe(fixedFraction)
  h.undo()
  expect(h.snapshot()).toMatchObject({ revision: 3, draft: { P: brokenFraction } })
  expect(h.repair('P',1,fix)).toBe(false)
  h.redo()
  expect(h.snapshot().draft.P.text).toBe(fixedFraction)
})
it('跨分量与多框事务共用一个撤销栈，撤销后新输入清除重做', () => {
  const h = new DocumentHistory()
  const start = h.snapshot().draft
  h.commit(0, { P: brokenFraction })
  h.commit(1, { Q: { text: 'y', dialect: 'latex' } })
  h.undo()
  expect(h.snapshot().draft).toEqual({ ...start, P: brokenFraction })
  h.undo()
  expect(h.snapshot().draft).toEqual(start)
  h.commit(4, { P: start.Q, Q: start.P })
  expect(h.canRedo).toBe(false)
  h.undo()
  expect(h.snapshot().draft).toEqual(start)
})
it('仅发送最新等待请求，迟到旧响应不能重复覆盖', () => {
  const send = vi.fn(), accept = vi.fn()
  const scheduler = new LatestSampler(send, accept)
  const request = (id: number): SampleRequest => ({ id, axes: grid, programs: [[],[]] })
  for (const id of [1,2,3]) scheduler.submit(request(id))
  expect(send.mock.calls.map(([req])=>req.id)).toEqual([1])
  scheduler.receive({ id: 1, error: 'old' })
  expect(accept).not.toHaveBeenCalled()
  expect(send.mock.calls.map(([req])=>req.id)).toEqual([1,3])
  scheduler.receive({ id: 3, error: 'new' })
  scheduler.receive({ id: 1, error: 'late' })
  expect(accept.mock.calls).toEqual([[{ id: 3, error: 'new' }]])
})
it('无效草稿立即使在途和待发计算失效，保留已有快照', () => {
  const send = vi.fn(), accept = vi.fn()
  const scheduler = new LatestSampler(send, accept)
  scheduler.submit({ id: 1, axes: grid, programs: [[],[]] })
  scheduler.submit({ id: 2, axes: grid, programs: [[],[]] })
  scheduler.invalidate(3)
  scheduler.receive({ id: 1, error: 'old' })
  expect(send).toHaveBeenCalledTimes(1)
  expect(accept).not.toHaveBeenCalled()
})
