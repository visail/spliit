import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Recreate the previous data format inside the disposable database. No production URLs.
export async function legacy({
  a,
  b,
  user,
  other,
  manage,
  pool,
  previous,
  today,
}) {
  const name = '历史未付'
  const { g } = await manage('create', { name })
  for (const login of [user, other]) await manage('assign', { g, login })
  const A = (await a('book', { g })).me.pid,
    B = (await b('book', { g })).me.pid
  const period = previous.slice(0, 7)
  const key = randomUUID()
  const { id } = await a('post', {
    g,
    key,
    day: previous,
    amount: 505,
    payer: A,
    weights: { [A]: 1, [B]: 1 },
    title: '跨月测试',
  })
  const before = await a('mobileBook', { g })
  const amount = (await b('mobileBook', { g })).rows[0].myShare
  const payment = randomUUID()
  const snap = {
    rows: before.rows,
    balances: {
      [A]: { paid: 505, paidFor: 505 - amount, total: amount },
      [B]: { paid: 0, paidFor: amount, total: -amount },
    },
  }
  await pool.query(
    'insert into statement_aa(g,period,snapshot) values($1,$2,$3)',
    [g, period, snap],
  )
  await pool.query(
    'insert into transfer(id,g,period,debtor,creditor,cents,sent) values($1,$2,$3,$4,$5,$6,now())',
    [payment, g, period, B, A, amount],
  )
  await pool.query(readFileSync('room/schema.sql', 'utf8'))
  assert.equal((await a('preview', { g })).count, 0)
  assert.ok((await manage('archive', { g, name })).blocked)
  await a('received', { g, id: payment })
  await a('post', {
    g,
    key: randomUUID(),
    title: '结后冲销',
    day: today,
    reversal: id,
  })
  const p = await b('preview', { g })
  assert.equal(p.count, 1)
  assert.equal(p.plan[0].amount, amount)
  assert.equal(p.plan[0].from, A)
  const batch = await a('issue', { g, token: p.token })
  const read = await b('book', { g })
  assert.deepEqual(read.bills.find((x) => x.period === period).snapshot, snap)
  assert.equal(read.bills.find((x) => x.period === period).state, '已结清')
  assert.equal(
    read.bills.find((x) => x.period === batch.period).state,
    '结算中',
  )
  assert.equal((await a('preview', { g })).count, 0)
  console.log(
    'Legacy sent transfer preserved, exact reversal after settlement and independent new batch OK',
  )
}
