import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { batch, tx } from '../../room/books.mjs'

export async function noticeTests({
  a,
  b,
  user,
  other,
  manage,
  settle,
  pool,
  today,
  restart,
  groups,
}) {
  const name = '通知隔离'
  const { g } = await manage('create', { name })
  for (const login of [user, other]) await manage('assign', { login, g })
  const book = () => a('mobileBook', { g })
  const A = (await book()).me.pid,
    B = (await b('book', { g })).me.pid
  const inbox = async (c) =>
    (await c('notices')).notices.filter((n) => n.g === g)
  const unread = async (c) =>
    (await c('mobileHome')).groups.find((x) => x.g === g)?.unread
  const first = today.slice(0, 7) + '-01'
  const post = async (n, amount, payer, weights = { [A]: 1, [B]: 1 }) => {
    const d = new Date(first)
    d.setUTCMonth(d.getUTCMonth() + n)
    return a('post', {
      g,
      key: randomUUID(),
      day: d.toISOString().slice(0, 10),
      title: '合成房租',
      amount,
      payer,
      weights,
    })
  }
  await post(-2, 10000, A)
  await post(-1, 4000, B)
  await settle()
  assert.equal((await book()).bills.length, 2)
  assert.equal(await unread(a), 0)
  const preview = () => a('preview', { g })
  const issue = (token) => a('issue', { g, token })
  const stale = await preview()
  await post(0, 2000, A)
  assert.ok((await issue(stale.token)).stale)
  const p = await preview()
  assert.equal(p.balances[A].total, 4000)
  assert.equal(p.plan[0].amount, 4000)
  await assert.rejects(
    tx(async (q) => {
      await q('select id from "Group" where id=$1 for update', g)
      await batch(q, g, { pid: A }, { op: 'issue', token: p.token })
      assert.equal(
        (await q('select * from settlement_notice where g=$1', g)).length,
        2,
      )
      throw Error('synthetic rollback')
    }),
    /synthetic rollback/,
  )
  assert.deepEqual(await inbox(a), [])
  assert.deepEqual(await inbox(b), [])
  const [x, y] = await Promise.all([
    issue(p.token),
    b('issue', { g, token: p.token }),
    settle(),
  ])
  assert.equal(x.period, y.period)
  assert.ok(x.duplicate || y.duplicate)
  await restart()
  assert.ok((await issue(p.token)).duplicate)
  for (const c of [a, b]) {
    assert.equal((await inbox(c)).length, 1)
    assert.equal(await unread(c), 1)
  }
  const [n] = await inbox(a)
  assert.equal(n.period, x.period)
  const read = { g, id: n.id }
  await b('readNotice', read, 403)
  await a('readNotice', { ...read, g: groups[0] }, 403)
  assert.equal(await unread(a), 1)
  for (const result of await Promise.all([
    a('readNotice', read),
    a('readNotice', read),
  ])) {
    assert.equal(result.focus, x.period)
    assert.equal(
      result.bills.find((i) => i.period === x.period).waiting.length,
      2,
    )
  }
  const readTime = (await inbox(a))[0].read_at
  assert.ok(readTime)
  await restart()
  await a('readNotice', read)
  assert.equal((await inbox(a))[0].read_at, readTime)
  assert.equal(await unread(a), 0)
  assert.equal(await unread(b), 1)
  const [{ id }] = (await book()).payments
  await a('sent', { g, id }, 403)
  await b('sent', { g, id })
  await a('received', { g, id })
  for (const c of [a, b]) await c('ack', { g, period: x.period })
  assert.equal(
    (await book()).bills.find((i) => i.period === x.period).state,
    '已结清',
  )
  assert.equal((await preview()).count, 0)
  await post(0, 101, A, { [A]: 1 })
  const z = await issue((await preview()).token)
  assert.equal((await inbox(a)).length, 2)
  assert.equal((await inbox(b)).length, 1)
  await a('ack', { g, period: z.period })
  await manage('archive', { g, name })
  assert.deepEqual(await inbox(a), [])
  await a('readNotice', read, 403)
  await manage('restore', { g, name })
  await manage('remove', { g, login: user })
  assert.deepEqual(await inbox(a), [])
  await a('readNotice', read, 403)
  assert.equal(await unread(a), undefined)
  assert.equal(await unread(b), 1)
  console.log(
    'Notices OK: two reports silent, third month +40.00, rollback, stale, concurrent issue, retry and restart, owner-only reads, no implicit ack, zero-net only participant, outsider excluded, paid history, archive and revocation',
  )
}
