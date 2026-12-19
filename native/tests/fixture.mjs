import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import sharp from 'sharp'

assert.equal(process.env.ROOM_TEST, 'disposable')
const origin = 'https://127.0.0.1:3443',
  d = process.env.ROOM_TLS_DIR
const password = randomUUID(),
  user = '云朵',
  other = '薄荷'
Object.assign(process.env, {
  APP_ORIGIN: origin,
  ADMIN_LOGIN: '测试管家',
  ADMIN_PASSWORD: randomUUID(),
  VISION: '1',
  VISION_KEY: randomUUID(),
  VISION_URL: 'http://127.0.0.1:3077/chat/completions',
})
const custom = !process.argv.includes('--emulator')
if (custom) {
  const { initialize, prefix } = await import('../../room/slug.mjs')
  const { writeFileSync } = await import('node:fs')
  const f = d + '/install.env'
  writeFileSync(f, 'KEEP=unchanged\nADMIN_SLUG=\n')
  initialize(f)
  const original = readFileSync(f, 'utf8')
  initialize(f)
  assert.ok(
    readFileSync(f, 'utf8') === original &&
      /^KEEP=unchanged\nADMIN_SLUG=[A-Za-z]{5}\n$/.test(original),
  )
  for (const value of ['admin', 'SHARE', '12', 'abcdef', '汉字'])
    assert.throws(() => prefix(value))
  process.env.ADMIN_SLUG = original.trim().split('=').at(-1)
}
const base = '/' + (process.env.ADMIN_SLUG || 'admin')
const root = process.cwd(),
  legacy = process.env.COMPAT_OLD
if (legacy) process.chdir(legacy)
const { pool, local, settle } = await import(
  legacy ? legacy + '/room/books.mjs' : '../../room/books.mjs'
)
const { start } = await import(
  legacy ? legacy + '/room/server.mjs' : '../../room/server.mjs'
)
const today = local().slice(0, 10),
  month = today.slice(0, 7),
  previous = new Date(Date.parse(month + '-01') - 86400000)
    .toISOString()
    .slice(0, 10)
await pool.query(
  readFileSync('room/schema.sql', 'utf8').split('-- Optional metadata')[0],
)
await pool.query(`insert into "Group"(id,name) values ('00000000-0000-4000-8000-000000000000','历史测试');
insert into "Participant"(id,name,"groupId") values('legacy','旧成员','00000000-0000-4000-8000-000000000000');
insert into "Expense"(id,title,amount,"paidById","groupId","expenseDate") values('old','旧费用',301,'legacy','00000000-0000-4000-8000-000000000000',current_date);
insert into "ExpensePaidFor"("expenseId","participantId",shares) values('old','legacy',1);
insert into posting(id,period) values('old','2020-01');
insert into statement_aa(g,period,snapshot) values('00000000-0000-4000-8000-000000000000','2020-01','{"original":301}')`)
let server = await start()
assert.deepEqual(
  (
    await pool.query(
      `select kind,memo,amount,snapshot from posting join "Expense" using(id),statement_aa where id='old'`,
    )
  ).rows,
  [{ kind: null, memo: null, amount: 301, snapshot: { original: 301 } }],
)
console.log(
  'pre-mobile database upgraded with existing unclassified expense and snapshot unchanged',
)
let scans = 0,
  fields = {}
const mock = http
  .createServer(async (req, res) => {
    let s = ''
    for await (const part of req) s += part
    const b = JSON.parse(s)
    assert.equal(b.model, 'deepseek-flash')
    assert.equal(b.response_format.type, 'json_object')
    scans++
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                ...fields,
                platform: '微信',
                status: '支付成功',
                kind: '消费',
                amount: 3870,
                day: today,
                title: '社区便利店',
              }),
            },
          },
        ],
      }),
    )
  })
  .listen(3077, '127.0.0.1')
const tls = https
  .createServer(
    { key: readFileSync(d + '/leaf.key'), cert: readFileSync(d + '/leaf.pem') },
    (req, res) => {
      if (req.url === '/qa-login' && process.argv.includes('--emulator')) {
        res.setHeader('Cache-Control', 'no-store')
        res.end(password)
        return
      }
      const up = http.request(
        {
          host: '127.0.0.1',
          port: 3000,
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (reply) => {
          res.writeHead(reply.statusCode, reply.headers)
          reply.pipe(res)
        },
      )
      up.on('error', () => res.end())
      req.pipe(up)
    },
  )
  .listen(3443, '127.0.0.1')
function client(admin = false) {
  let cookie = ''
  return async (op, data = {}, expected = 200) => {
    const resp = await fetch(origin + (admin ? base + '/api' : '/api'), {
      method: 'POST',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({ ...data, op }),
    })
    assert.equal(resp.status, expected, op)
    if (resp.headers.has('set-cookie'))
      cookie = resp.headers.get('set-cookie').split(';')[0]
    return resp.json()
  }
}
const manage = client(true),
  a = client(),
  b = client()
await manage('login', {
  login: process.env.ADMIN_LOGIN,
  password: process.env.ADMIN_PASSWORD,
})
for (const [login, c] of [
  [user, a],
  [other, b],
]) {
  const r = await manage('register', { login })
  await c('login', { login, password: r.temporary })
  assert.equal((await c('mobileHome')).change, true)
  await c('change', { password })
}
const groups = []
for (const name of ['春日公寓', '周末小厨房', '旅行小队', '独立测试']) {
  const { g } = await manage('create', { name })
  if (name !== '独立测试') await manage('assign', { g, login: user })
  if (name !== '旅行小队') await manage('assign', { g, login: other })
  groups.push(g)
}
const g = groups[0],
  A = (await a('mobileBook', { g })).me.pid,
  B = (await b('mobileBook', { g })).me.pid
await a('mobileBook', { g: groups[3] }, 403)
assert.equal((await a('mobileHome')).groups.length, 3)
const post = (amount, kind, payer = A, day = today) => ({
  g,
  amount,
  kind,
  day,
  payer,
  key: randomUUID(),
  title: kind.split('/')[1],
  weights: { [A]: 3, [B]: 7 },
})
const rent = post(360000, '房租/月租', A, previous)
await a('post', { ...rent, kind: '房租/无效' }, 403)
await a('post', { ...rent, memo: 'z'.repeat(101) }, 403)
await Promise.all([a('post', rent), a('post', rent)])
await settle()
await settle()
const bill = (await a('mobileBook', { g })).bills.find(
  (x) => x.period === previous.slice(0, 7),
)
assert.equal(bill.snapshot.rows.length, 1)
const when = (day) =>
  month + '-' + String(Math.min(+today.slice(-2), day)).padStart(2, '0')
for (const [amount, kind, payer, day] of [
  [320000, '房租/月租', A, 1],
  [13920, '水电燃气/电费', B, 4],
  [4600, '日用品/清洁', A, 8],
  [7200, '通讯/宽带', B, 11],
  [9200, '餐饮/买菜', A, 14],
  [3500, '日用品/纸品', B, 16],
]) {
  await (payer === A ? a : b)('post', {
    ...post(amount, kind, payer, when(day)),
    memo: '合成测试',
  })
}
await a('post', {
  ...post(16120, '餐饮/聚餐'),
  g: groups[1],
  payer: (await a('mobileBook', { g: groups[1] })).me.pid,
  weights: { [(await a('mobileBook', { g: groups[1] })).me.pid]: 1 },
})
const aa = (await a('mobileBook', { g })).rows,
  bb = (await b('mobileBook', { g })).rows
for (const x of aa)
  assert.equal(x.myShare + bb.find((y) => y.id === x.id).myShare, x.amount)
assert.equal(aa.length, 7)
const current = aa.filter((x) => x.day.startsWith(month))
assert.equal(current.length, 6)
assert.equal(
  current.reduce((sum, x) => sum + x.amount, 0),
  358420,
)
assert.equal(
  current.reduce((sum, x) => sum + x.myShare, 0),
  107526,
)
assert.equal(
  current.filter((x) => x.payer === A).reduce((sum, x) => sum + x.amount, 0),
  333800,
)
assert.ok(current.every((x) => x.memo === '合成测试' && x.kind.includes('/')))
console.log('Period totals in fen 358420 paid 333800 share 107526 OK')
assert.equal(
  +(await a('mobileHome')).groups.find((x) => x.g === g).paid,
  aa.filter((x) => x.payer === A).reduce((n, x) => n + x.amount, 0),
)
await manage('remove', { login: user, g: groups[2] })
await a('mobileBook', { g: groups[2] }, 403)
for (const op of ['searchRows', 'exportRows']) {
  for (const id of [groups[2], groups[3]])
    await a(op, { g: id, from: today, to: today }, 403)
}
assert.equal((await a('mobileHome')).groups.length, 2)
await manage('assign', { login: user, g: groups[2] })
assert.equal(
  (await a('mobileBook', { g })).bills.find((x) => x.period === bill.period)
    .issued,
  bill.issued,
)
console.log(
  'mobileHome, mobileBook, active membership, removal, category validation, dedup, per-person share reconciliation, month rerun OK',
)
if (!legacy && !process.argv.includes('--emulator')) {
  const { categoryTests } = await import('./category.mjs')
  await categoryTests(
    (x) => (fields = x),
    () => scans,
  )
}
if (process.argv.includes('--notices')) {
  const { noticeTests } = await import('./notices.mjs')
  await noticeTests({
    a,
    b,
    user,
    other,
    manage,
    settle,
    pool,
    today,
    groups,
    restart: async () => {
      await new Promise((resolve) => server.close(resolve))
      server = await start()
    },
  })
  server.close()
  tls.close()
  mock.close()
  await pool.end()
} else if (process.argv.includes('--presets')) {
  const { presetTests } = await import('./presets.mjs')
  await presetTests({ a, b, manage, user, other, today, groups })
  server.close()
  tls.close()
  mock.close()
  await pool.end()
} else if (!process.argv.includes('--emulator')) {
  const { reconcileTests } = await import('./reconcile.mjs')
  await reconcileTests({ a, b, g, post, A, B, previous, today, month, bill })

  await a('post', {
    g,
    key: randomUUID(),
    day: today,
    title: '更正',
    reversal: aa.find((x) => x.day === previous).id,
  })
  const after = await a('mobileBook', { g })
  const undo = after.rows.find((x) => x.reversal)
  assert.equal(undo.kind, '房租/月租')
  assert.equal(undo.myShare, -108000)
  assert.deepEqual(
    after.bills.find((x) => x.period === bill.period).snapshot,
    bill.snapshot,
  )
  console.log('Cross-month reversal kept category and immutable statement OK')
  const { legacy } = await import('./legacy.mjs')
  await legacy({ a, b, user, other, manage, pool, previous, today })
  const { exercise } = await import('./flexible.mjs')
  await exercise({ a, b, manage, settle, pool, today, user, other })
  const { monthlyTests } = await import('./monthly.mjs')
  await monthlyTests({
    a,
    b,
    manage,
    pool,
    today,
    user,
    other,
    settle,
    restart: async () => {
      await new Promise((resolve) => server.close(resolve))
      server = await start()
    },
  })
  for (const url of ['/admin', '/admin/app.js'])
    assert.equal((await fetch(origin + url)).status, 404)
  assert.equal(
    (await fetch(origin + '/admin/api', { method: 'POST' })).status,
    403,
  )
  assert.equal((await fetch(origin + base)).status, 200)
  assert.equal((await fetch(origin + base + '/app.js')).status, 200)
  assert.equal((await fetch(origin + '/capabilities')).status, 200)
  await client(true)('login', { login: user, password }, 403)
  await new Promise((resolve) => server.close(resolve))
  server = await start()
  assert.equal((await fetch(origin + base)).status, 200)
  assert.ok((await manage('list')).accounts.length)
  console.log(
    'One-time admin prefix, old routes closed, user rejected, same prefix restart OK',
  )
  await manage('revoke', { login: user })
  await a('mobileHome', {}, 401)
  await new Promise((resolve) => server.close(resolve))
  process.env.ADMIN_SLUG = ''
  const fallback = await import('../../room/server.mjs?fallback')
  server = await fallback.start()
  assert.equal((await fetch(origin + base)).status, 404)
  assert.equal((await fetch(origin + '/admin')).status, 200)
  await new Promise((resolve) => server.close(resolve))
  process.env.ADMIN_SLUG = base.slice(1)
  server = await start()
  await manage('list', {}, 401)
  console.log('Previous admin ticket invalid after prefix switch and return OK')
  server.close()
  tls.close()
  mock.close()
  await pool.end()
} else {
  if (legacy) {
    const { existsSync, writeFileSync } = await import('node:fs')
    const ready = (n) => {
      console.log(n, scans)
      writeFileSync(d + '/' + n, 'ok')
    }
    const wait = async (n) => {
      while (!existsSync(d + '/' + n))
        await new Promise((r) => setTimeout(r, 300))
    }
    const tables = async () =>
      (
        await pool.query(
          "select count(*)::int as n from pg_tables where schemaname='public' and tablename in ('monthly_template','monthly_draft','split_preset','settlement_notice')",
        )
      ).rows[0].n
    const tickets = async () =>
      (await pool.query('select count(*)::int as n from ticket')).rows[0].n
    assert.equal(await tables(), 0)
    ready('legacyReady')
    await wait('upgrade')
    const prior = await a('mobileBook', { g }),
      sessions = await tickets()
    assert.equal(prior.rows.length, 8)
    await new Promise((resolve) => server.close(resolve))
    process.chdir(root)
    const modern = await import('../../room/server.mjs')
    server = await modern.start()
    assert.equal(await tables(), 4)
    assert.equal(await tickets(), sessions)
    assert.deepEqual(await a('mobileBook', { g }), prior)
    fields = {
      purpose: '居家采购',
      detail: '书桌',
      candidates: [
        { id: '日用品/纸品', score: 0.42 },
        { id: '家居/家具', score: 0.94 },
      ],
    }
    ready('upgraded')
    await wait('checkOld')
    const updated = await a('mobileBook', { g })
    assert.equal(updated.rows.length, 9)
    assert.deepEqual(
      updated.bills.find((x) => x.period === bill.period).snapshot,
      bill.snapshot,
    )
    assert.equal(updated.bills[0].confirmations.length, 1)
    assert.equal(scans, 1)
    ready('oldOK')
    await wait('reverse')
    const recent = (await a('mobileBook', { g: groups[1] })).rows
    assert.ok(recent.some((x) => x.amount === 3870 && x.kind === '日用品/纸品'))
    assert.equal(scans, 3)
    await new Promise((resolve) => server.close(resolve))
    process.chdir(legacy)
    fields = {}
    server = await start()
    ready('reversed')
    await wait('done')
    assert.equal(scans, 4)
    assert.ok(
      (await a('mobileBook', { g })).rows.some(
        (x) => x.amount === 3870 && x.kind === '日用品/纸品',
      ),
    )
    ready('bothOK')
  }
  console.log('READY')
  setInterval(async () => {
    if (!global.revoked && readFileSyncSafe(d + '/revoke')) {
      global.revoked = true
      await manage('revoke', { login: user })
      console.log('REVOKED', scans, 'mock scans')
    }
  }, 2000)
}
function readFileSyncSafe(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}
