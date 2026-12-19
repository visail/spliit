import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function exercise({
  a,
  b,
  manage,
  settle,
  pool,
  today,
  user,
  other,
}) {
  const name = '跨月合并'
  const { g } = await manage('create', { name })
  for (const login of [user, other]) await manage('assign', { login, g })
  const book = () => a('mobileBook', { g })
  const A = (await book()).me.pid,
    B = (await b('book', { g })).me.pid
  const first = today.slice(0, 7) + '-01'
  const shift = (n) => {
    const d = new Date(first)
    d.setUTCMonth(d.getUTCMonth() + n)
    return d.toISOString().slice(0, 10)
  }
  const post = (payer, amount, n, weights = { [A]: 1, [B]: 1 }) =>
    a('post', {
      g,
      key: randomUUID(),
      payer,
      amount,
      day: shift(n),
      weights,
      title: '月费',
    })
  await post(A, 10000, -2)
  await post(B, 4000, -1)
  await settle()
  const initial = await book()
  assert.equal(initial.payments.length, 0)
  assert.equal(initial.bills.length, 2)
  assert.ok(
    initial.bills.every(
      (x) => x.mode === 'report' && x.state === '已出账 · 待结算',
    ),
  )
  const preview = () => a('preview', { g })
  const issue = (token) => a('issue', { g, token })
  const stale = await preview()
  await post(A, 2000, 0)
  assert.ok((await issue(stale.token)).stale)
  assert.ok((await manage('archive', { g, name })).blocked)
  await a('archive', { g, name }, 403)
  const p = await preview()
  assert.equal(p.count, 3)
  assert.equal(p.balances[A].total, 4000)
  assert.equal(p.plan[0].amount, 4000)
  const [x, y] = await Promise.all([
    issue(p.token),
    b('issue', { g, token: p.token }),
    settle(),
  ])
  assert.equal(x.period, y.period)
  assert.ok(x.duplicate || y.duplicate)
  const period = x.period
  const state = async () =>
    (await book()).bills.find((v) => v.period === period)
  assert.equal((await preview()).count, 0)
  assert.ok((await manage('remove', { g, login: user })).blocked)
  await a('ack', { g, period, pid: B }, 403)
  await Promise.all([a('ack', { g, period }), a('ack', { g, period })])
  assert.deepEqual((await state()).waiting, [B])
  await b('ack', { g, period })
  assert.equal((await state()).state, '结算中')
  const [{ id }] = (await book()).payments
  await b('sent', { g, id })
  assert.ok((await manage('archive', { g, name })).blocked)
  await a('received', { g, id })
  assert.equal((await state()).state, '已结清')
  await post(A, 101, 0, { [A]: 1 })
  const zero = await preview()
  assert.deepEqual(Object.keys(zero.balances), [A])
  assert.equal(zero.plan.length, 0)
  const [z] = await Promise.all([
    issue(zero.token),
    settle(new Date(shift(1) + 'T00:05:00+08:00')),
  ])
  await b('ack', { g, period: z.period }, 403)
  assert.ok((await manage('archive', { g, name })).blocked)
  await a('ack', { g, period: z.period })
  await settle(new Date(shift(1) + 'T00:06:00+08:00'))
  const all = await book()
  const report = all.bills.find((x) => x.period === first.slice(0, 7))
  assert.equal(report.snapshot.rows.length, 2)
  assert.equal(report.state, '已出账 · 已结清')
  assert.equal(all.payments.length, 1)
  const exported = await a('exportRows', { g, from: shift(-2), to: today })
  assert.equal(exported.count, 4)
  assert.equal(exported.csv.split('已结清').length - 1, 4)
  console.log(
    'CSV: four historical expenses retained, settled, one transfer excluded OK',
  )
  assert.equal((await preview()).count, 0)
  await manage('archive', { g, name: '错误' }, 403)
  await manage('archive', { g, name })
  assert.ok(!(await a('home')).groups.some((x) => x.g === g))
  assert.ok(!(await b('mobileHome')).groups.some((x) => x.g === g))
  for (const op of [
    'book',
    'mobileBook',
    'searchRows',
    'exportRows',
    'preview',
    'post',
    'prepareScan',
    'ack',
  ])
    await a(op, { g }, 403)
  await settle(new Date(shift(2) + 'T00:06:00+08:00'))
  await manage('restore', { g, name })
  assert.deepEqual((await book()).bills, all.bills)
  assert.equal((await b('book', { g })).rows.length, 4)
  assert.deepEqual(
    (await manage('list')).events
      .filter((x) => x.g === g)
      .slice(0, 2)
      .map((x) => x.action),
    ['restore', 'archive'],
  )
  assert.equal(
    (
      await pool.query(
        "select count(*)::int n from settlement_item where id='old'",
      )
    ).rows[0].n,
    1,
  )
  console.log(
    'Two monthly reports + third-month net, stale preview, concurrent issue, zero participant, independent acknowledgements, archive/restore, legacy exclusion OK',
  )
}
