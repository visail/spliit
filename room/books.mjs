import { createHash } from 'node:crypto'
import pg from 'pg'
import { getBalances, getSuggestedReimbursements } from '../src/lib/balances.ts'

export const pool = new pg.Pool({
  connectionString: process.env.POSTGRES_PRISMA_URL,
  connectionTimeoutMillis: 5000,
})
export function check(ok) {
  if (!ok) throw new Error('invalid')
}
export const local = (now = new Date()) =>
  new Date(+now + 28800000).toISOString()
export const next = (m) =>
  new Date(Date.parse(m + '-01T00:00Z') + 32 * 86400000)
    .toISOString()
    .slice(0, 7)
export async function tx(fn) {
  const c = await pool.connect()
  try {
    await c.query('begin')
    const result = await fn(
      async (sql, ...args) => (await c.query(sql, args)).rows,
    )
    await c.query('commit')
    return result
  } catch (e) {
    await c.query('rollback')
    throw e
  } finally {
    c.release()
  }
}
export async function entries(q, g, m = null) {
  return q(
    `select e.id,e.title,e.amount,e."paidById" payer,e."splitMode",to_char(e."expenseDate",'YYYY-MM-DD') as "day",p.period,p.actor,p.reversal,p.kind,p.memo,e."createdAt",
jsonb_object_agg(f."participantId",f.shares) weights
from "Expense" e join posting p on e.id=p.id join "ExpensePaidFor" f on f."expenseId"=e.id
where e."groupId"=$1 and not e."isReimbursement" and ($2::text is null or p.period=$2)
group by e.id,p.id order by e."createdAt" desc,e.id`,
    g,
    m,
  )
}
export function summarize(rows) {
  const balances = {}
  for (const row of rows) {
    // Replay the original seed and positive amount so reversing a tie cancels exactly.
    const sign = row.reversal ? -1 : 1
    const parts = getBalances([
      {
        ...row,
        id: row.reversal || row.id,
        amount: Math.abs(row.amount),
        paidBy: { id: row.payer },
        paidFor: Object.entries(row.weights).map(([id, shares]) => ({
          participant: { id },
          shares,
        })),
      },
    ])
    for (const [id, b] of Object.entries(parts)) {
      const target = (balances[id] ??= { paid: 0, paidFor: 0, total: 0 })
      for (const k of Object.keys(b)) {
        target[k] += sign * b[k]
        check(Number.isSafeInteger(target[k]))
      }
    }
  }
  return balances
}
export async function settle(now = new Date()) {
  const cut = local(new Date(+now - 300000)).slice(0, 7)
  for (const { g } of (await pool.query('select distinct g from member'))
    .rows) {
    await tx(async (q) => {
      if (
        !(
          await q(
            'select id from "Group" where id=$1 and archived_at is null for update',
            g,
          )
        ).length
      )
        return
      const [{ last, first }] = await q(
        `select (select max(period) from statement_aa where mode<>'batch' and g=$1) last,
least(to_char("createdAt"+interval '8 hours','YYYY-MM'),(select min(period) from posting join "Expense" using(id) where "groupId"=$1)) first from "Group" where id=$1`,
        g,
      )
      for (let m = last ? next(last) : first; m < cut; m = next(m)) {
        const rows = await entries(q, g, m),
          balances = summarize(rows)
        for (const { pid } of await q(
          'select pid from member where g=$1 and active',
          g,
        ))
          balances[pid] ??= { paid: 0, paidFor: 0, total: 0 }
        await q(
          "insert into statement_aa(g,period,snapshot,mode) values($1,$2,$3,'report')",
          g,
          m,
          { rows, balances },
        )
      }
    })
  }
}
export async function post(q, g, me, b, people) {
  const original = b.reversal
    ? (await entries(q, g)).find((x) => x.id === b.reversal)
    : null
  if (b.reversal)
    check(
      original && !original.reversal && (me.owner || original.actor === me.pid),
    )
  const { payer, weights } = original || b
  const amount = original ? -original.amount : b.amount
  const ids = people.filter((p) => p.active).map((p) => p.pid)
  check(
    ids.includes(payer) &&
      Object.keys(weights).length > 0 &&
      Object.entries(weights).every(
        ([id, v]) =>
          ids.includes(id) && Number.isInteger(v) && v > 0 && v <= 1000000,
      ),
  )
  check(
    original || (Number.isInteger(amount) && amount > 0 && amount <= 100000000),
  )
  const [{ last }] = await q(
    'select max(period) last from statement_aa where mode<>$2 and g=$1',
    g,
    'batch',
  )
  const period =
    last && b.day.slice(0, 7) <= last ? next(last) : b.day.slice(0, 7)
  const id = me.pid + '-' + b.key
  const inserted = await q(
    'insert into "Expense"(id,title,amount,"paidById","groupId","expenseDate","splitMode") values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning id',
    id,
    b.title,
    amount,
    payer,
    g,
    b.day,
    Object.values(weights).every((x) => x === 1) ? 'EVENLY' : 'BY_SHARES',
  )
  if (!inserted.length) return { duplicate: true }
  await q(
    'insert into posting(id,actor,period,reversal,digest,kind,memo) values($1,$2,$3,$4,$5,$6,$7)',
    id,
    me.pid,
    period,
    b.reversal || null,
    b.digest || null,
    original ? original.kind : (b.kind ?? null),
    b.memo ?? null,
  )
  for (const [pid, v] of Object.entries(weights))
    await q(
      'insert into "ExpensePaidFor"("expenseId","participantId",shares) values($1,$2,$3)',
      id,
      pid,
      v,
    )
  return { id }
}

// Every caller holds the same Group row lock as post(), membership and the scheduler.
export async function ledger(q, g) {
  const bills = await q(
    'select * from statement_aa where g=$1 order by issued desc,period desc',
    g,
  )
  const payments = await q('select * from transfer where g=$1 order by id', g)
  const acks = await q(
    'select period,pid,confirmed from settlement_ack where g=$1',
    g,
  )
  const status = new Map()
  for (const b of bills) {
    if (b.mode === 'report') continue
    b.confirmations = acks.filter((a) => a.period === b.period)
    b.waiting =
      b.mode === 'batch'
        ? Object.keys(b.snapshot.balances).filter(
            (id) => !b.confirmations.some((a) => a.pid === id),
          )
        : []
    b.state =
      b.waiting.length ||
      payments.some((t) => t.period === b.period && !t.received)
        ? '结算中'
        : '已结清'
    status.set(b.period, b.state)
  }
  const mapping = new Map(
    (await q('select id,period from settlement_item where g=$1', g)).map(
      (x) => [x.id, x.period],
    ),
  )
  const state = (id) => status.get(mapping.get(id)) || '待结算'
  for (const b of bills)
    if (b.mode === 'report') {
      const states = new Set(b.snapshot.rows.map((x) => state(x.id)))
      b.state = '已出账 · ' + ([...states].join(' / ') || '无流水')
    }
  return { bills, payments, state, mapping }
}
export async function blocks(q, g, pid) {
  const l = await ledger(q, g)
  if (
    l.bills.some(
      (b) => b.state === '结算中' && (!pid || b.snapshot.balances[pid]),
    )
  )
    return true
  return (await entries(q, g)).some(
    (x) =>
      !l.mapping.has(x.id) && (!pid || x.payer === pid || pid in x.weights),
  )
}
export async function batch(q, g, me, b) {
  const l = await ledger(q, g)
  if (b.op === 'ack') {
    const bill = l.bills.find(
      (v) => v.mode === 'batch' && v.period === b.period,
    )
    check(bill?.snapshot.balances[me.pid] && !b.pid)
    await q(
      'insert into settlement_ack(g,period,pid) values($1,$2,$3) on conflict do nothing',
      g,
      b.period,
      me.pid,
    )
    return {}
  }
  const rows = (await entries(q, g)).filter((x) => !l.mapping.has(x.id))
  const balances = summarize(rows),
    plan = getSuggestedReimbursements(balances)
  const token = createHash('sha256')
    .update(JSON.stringify([g, rows, balances, plan]))
    .digest('hex')
  const preview = {
    token,
    balances,
    plan,
    count: rows.length,
    first: rows.map((x) => x.day).sort()[0],
    last: rows
      .map((x) => x.day)
      .sort()
      .at(-1),
  }
  if (b.op === 'preview') return preview
  check(typeof b.token === 'string' && /^[0-9a-f]{64}$/.test(b.token))
  const period = 'B' + b.token
  if (l.bills.some((x) => x.period === period))
    return { period, duplicate: true }
  if (!rows.length || b.token !== token) return { stale: true }
  await q(
    "insert into statement_aa(g,period,snapshot,mode) values($1,$2,$3,'batch')",
    g,
    period,
    { rows, balances, plan, actor: me.pid },
  )
  await q(
    'insert into settlement_item(id,g,period) select unnest($1::text[]),$2,$3',
    rows.map((x) => x.id),
    g,
    period,
  )
  for (const r of plan)
    await q(
      'insert into transfer(id,g,period,debtor,creditor,cents) values(gen_random_uuid(),$1,$2,$3,$4,$5)',
      g,
      period,
      r.from,
      r.to,
      r.amount,
    )
  // One durable notice per authorized participant, committed with the batch.
  await q(
    `insert into settlement_notice(g,period,pid)
     select m.g,$2,m.pid from member m join account a using(login)
     where m.g=$1 and m.active and not a.disabled and not a.temporary
     and (a.valid_until is null or a.valid_until>now()) and m.pid=any($3::text[])
     on conflict(g,period,pid) do nothing`,
    g,
    period,
    Object.keys(balances),
  )
  return { period }
}
