import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { next } from '../../room/books.mjs'
import { dueOn, sweepMonthly } from '../../room/monthly.mjs'

export async function monthlyTests({
  a,
  b,
  manage,
  pool,
  today,
  user,
  other,
  settle,
  restart,
}) {
  assert.equal(process.env.ROOM_TEST, 'disposable')
  assert.equal(dueOn('2024-02', 31), '2024-02-29')
  assert.equal(dueOn('2025-02', 30), '2025-02-28')
  assert.equal(dueOn('2025-04', 31), '2025-04-30')
  assert.equal(dueOn('2025-12', 31), '2025-12-31')
  const name = '每月测试'
  const { g } = await manage('create', { name })
  await manage('assign', { g, login: user })
  const list = () => a('monthly', { g })
  const book = () => a('mobileBook', { g })
  const A = (await book()).me.pid
  const id = randomUUID()
  const template = {
    g,
    id,
    revision: 0,
    title: '水费',
    payer: A,
    kind: '水电燃气/水费',
    dueDay: +today.slice(-2),
    amount: null,
    weights: { [A]: 1 },
  }
  for (const op of [
    'monthly',
    'saveMonthly',
    'confirmMonthly',
    'toggleMonthly',
  ])
    await b(op, template, 403)
  await manage('assign', { g, login: other })
  const B = (await b('book', { g })).me.pid
  for (const bad of [
    { dueDay: 32 },
    { dueDay: 0 },
    { kind: '不存在/项目' },
    { amount: 1.1 },
    { amount: 0 },
    { payer: '未知' },
    { weights: {} },
    { weights: { [B]: 0 } },
  ])
    await a('saveMonthly', { ...template, ...bad }, 403)
  template.payer = B
  template.weights = { [A]: 3, [B]: 7 }
  await Promise.all([a('saveMonthly', template), a('saveMonthly', template)])
  const before = await list()
  assert.equal(before.templates.length, 1)
  assert.equal(before.drafts.length, 1)
  const draft = before.drafts[0]
  assert.equal(draft.due, today)
  assert.equal(draft.config.amount, null)
  assert.equal((await book()).rows.length, 0)
  assert.equal((await a('preview', { g })).count, 0)
  await Promise.all([sweepMonthly(), sweepMonthly()])
  await restart()
  assert.deepEqual(await list(), before)
  await a('saveMonthly', {
    ...template,
    revision: 1,
    amount: 9999,
    title: '房租',
    kind: '房租/月租',
  })
  assert.deepEqual((await list()).drafts, before.drafts)
  await b('saveMonthly', { ...template, revision: 1 }, 403)
  const confirm = { ...template, id: draft.id, day: today }
  await a('confirmMonthly', confirm, 403)
  await manage('remove', { g, login: other })
  const lost = await list()
  assert.deepEqual(lost.drafts[0].removed, [B])
  await b('monthly', { g }, 403)
  await b('confirmMonthly', { ...confirm, amount: 114 }, 403)
  await a('confirmMonthly', { ...confirm, amount: 115 }, 403)
  const corrected = { ...confirm, payer: A, weights: { [A]: 1 }, amount: 116 }
  await a('confirmMonthly', corrected, 403)
  await a('confirmMonthly', { ...corrected, reviewed: [B] })
  assert.equal((await book()).rows[0].amount, 116)
  assert.equal((await list()).drafts.length, 0)
  await manage('assign', { g, login: other })
  const alt = await manage('create', { name: '短月与停用' })
  await manage('assign', { ...alt, login: user })
  await manage('assign', { ...alt, login: other })
  const read = () => a('monthly', alt)
  const pa = (await a('book', alt)).me.pid,
    pb = (await b('book', alt)).me.pid
  const config = {
    ...template,
    ...alt,
    id: randomUUID(),
    title: '每月宽带',
    kind: '通讯/宽带',
    amount: 12000,
    dueDay: 31,
    payer: pa,
    weights: { [pa]: 3, [pb]: 7 },
  }
  await a('saveMonthly', config)
  const month = today.slice(0, 7),
    nextMonth = next(month)
  const byDate = async (day) => sweepMonthly(new Date(day + 'T00:00:00+08:00'))
  await Promise.all([byDate(dueOn(month, 31)), byDate(dueOn(month, 31))])
  const original = (await read()).drafts
  assert.equal(original.length, 1)
  assert.equal(original[0].config.amount, 12000)
  const toggle = (enabled, revision) =>
    a('toggleMonthly', { ...alt, id: config.id, enabled, revision })
  await toggle(false, 1)
  await byDate(dueOn(nextMonth, 31))
  assert.deepEqual((await read()).drafts, original)
  await toggle(true, 2)
  await manage('archive', { ...alt, name: '短月与停用' })
  await byDate(dueOn(nextMonth, 31))
  await a('monthly', alt, 403)
  await a('confirmMonthly', { ...config, id: original[0].id, day: today }, 403)
  await manage('restore', { ...alt, name: '短月与停用' })
  assert.deepEqual((await read()).drafts, original)
  await settle(new Date(nextMonth + '-01T00:05:00+08:00'))
  const report = (await a('mobileBook', alt)).bills[0]
  assert.equal(report.snapshot.rows.length, 0)
  assert.equal((await b('preview', alt)).count, 0)
  const args = { ...config, id: original[0].id, amount: 12345, day: today }
  await a('confirmMonthly', { ...args, g }, 403)
  const [one, two] = await Promise.all([
    a('confirmMonthly', args),
    b('confirmMonthly', args),
  ])
  assert.equal(one.id, two.id)
  assert.ok(one.duplicate || two.duplicate)
  await restart()
  assert.ok((await b('confirmMonthly', args)).duplicate)
  const result = await a('mobileBook', alt)
  assert.equal(result.rows.length, 1)
  assert.equal(result.rows[0].amount, 12345)
  assert.equal(result.rows[0].period, nextMonth)
  assert.equal(
    result.rows[0].myShare + (await b('mobileBook', alt)).rows[0].myShare,
    12345,
  )
  assert.deepEqual(result.bills[0].snapshot, report.snapshot)
  assert.equal((await a('preview', alt)).count, 1)
  // Simulate three missed months with a persisted cursor on another empty ledger.
  const missed = await manage('create', { name: '重启补发' })
  await manage('assign', { ...missed, login: user })
  const p = (await a('book', missed)).me.pid
  const back = {
    ...config,
    ...missed,
    id: randomUUID(),
    payer: p,
    weights: { [p]: 1 },
  }
  await a('saveMonthly', back)
  const earlier = new Date(month + '-01')
  earlier.setUTCMonth(earlier.getUTCMonth() - 3)
  await pool.query('update monthly_template set next_month=$2 where id=$1', [
    back.id,
    earlier.toISOString().slice(0, 10),
  ])
  await restart()
  const generated = (await a('monthly', missed)).drafts
  assert.equal(generated.length, dueOn(month, 31) === today ? 4 : 3)
  assert.ok(generated.every((d) => d.due === dueOn(d.due.slice(0, 7), 31)))
  await restart()
  assert.deepEqual((await a('monthly', missed)).drafts, generated)
  assert.equal((await a('book', missed)).rows.length, 0)
  console.log(
    'Monthly templates: membership, short months, missed cycles, immutable drafts, pause/archive, stale edits, restart, explicit correction, concurrent confirmations, expenses and settlement isolation OK',
  )
}
