import assert from 'node:assert/strict'
import { randomUUID as uuid } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { chromium } from 'playwright'
import sharp from 'sharp'

assert.equal(process.env.ROOM_TEST, 'disposable')
const tls = process.env.ROOM_TLS_DIR
const proxy = tls
  ? https
      .createServer(
        {
          cert: readFileSync(tls + '/leaf.pem'),
          key: readFileSync(tls + '/leaf.key'),
        },
        (req, res) => {
          const upstream = http.request(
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
          upstream.on('error', () => {
            res.writeHead(502)
            res.end()
          })
          req.pipe(upstream)
        },
      )
      .listen(3443, '127.0.0.1')
  : null
const origin = tls ? 'https://127.0.0.1:3443' : 'http://127.0.0.1:3000',
  password = uuid(),
  user = 'a' + uuid().slice(0, 8)
Object.assign(process.env, {
  APP_ORIGIN: origin,
  ADMIN_LOGIN: user,
  ADMIN_PASSWORD: password,
  VISION: '1',
  VISION_KEY: uuid(),
  VISION_URL: 'http://127.0.0.1:3077/chat/completions',
})
const { start } = await import('./server.mjs')
const { settle, pool, local, summarize } = await import('./books.mjs')
const today = local().slice(0, 10),
  first = today.slice(0, 7) + '-01',
  day = new Date(Date.parse(first) - 86400000).toISOString().slice(0, 10)
let mode = 'ok',
  calls = 0
const mock = http
  .createServer(async (req, res) => {
    let s = ''
    for await (const part of req) s += part
    const body = JSON.parse(s)
    assert.equal(req.url, '/chat/completions')
    assert.equal(body.model, 'deepseek-flash')
    assert.equal(body.response_format.type, 'json_object')
    assert.match(
      body.messages[0].content[1].image_url.url,
      /^data:image\/jpeg;base64,/,
    )
    assert.equal(req.headers.authorization, 'Bearer ' + process.env.VISION_KEY)
    calls++
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                mode === 'bad'
                  ? ''
                  : JSON.stringify({
                      platform: '微信',
                      kind: '消费',
                      status: mode === 'ok' ? '支付成功' : mode,
                      amount: 1234,
                      title: '测试超市',
                      day,
                    }),
            },
          },
        ],
      }),
    )
  })
  .listen(3077, '127.0.0.1')
let server,
  browser,
  rejectNext = false
const close = async () => {
  server.close()
  server.closeAllConnections()
  await once(server, 'close')
}
try {
  server = await start()
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--disable-dev-shm-usage'],
  })
  async function session(login, code) {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
    p.setDefaultTimeout(5000)
    p.on('pageerror', (e) => console.error(e.message))
    p.on('dialog', (d) =>
      rejectNext ? ((rejectNext = false), d.dismiss()) : d.accept(),
    )
    await p.goto(origin)
    await p.fill('[name=login]', login)
    await p.fill('[name=password]', password)
    if (code) await p.fill('[name=code]', code)
    await p.getByText('进入账本').click()
    await p.getByText(/· 退出$/).waitFor()
    return p
  }
  const call = (p, op, data = {}) =>
    p.evaluate(
      async (b) => {
        const r = await fetch('/api', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(b),
        })
        return r.ok ? await r.json() : r.status
      },
      { op, ...data },
    )
  const a = await session(user)
  const cookie = (await a.context().cookies()).find((x) => x.name === 'aa')
  assert.ok(
    cookie.httpOnly && cookie.sameSite === 'Strict' && cookie.secure === !!tls,
  )
  assert.equal(await a.evaluate(() => document.cookie.includes('aa=')), false)
  console.log('cookie flags OK', tls ? 'HTTPS proxy' : 'HTTP loopback')
  await a.fill('[name=name]', '测试合租')
  await a.getByText('创建账本').click()
  await a.locator('[name=amount]').waitFor()
  const { g } = (await call(a, 'home')).groups[0]
  const b = await session('b' + user, (await call(a, 'invite', { g })).code)
  await a.getByText('刷新', { exact: true }).click()
  const {
      me: { pid: A },
    } = await call(a, 'book', { g }),
    {
      me: { pid: B },
    } = await call(b, 'book', { g })
  const other = await call(a, 'create', { name: '另一本' })
  for (const op of [
    'book',
    'invite',
    'prepareScan',
    'scan',
    'post',
    'sent',
    'received',
    'leave',
  ])
    assert.equal(await call(b, op, other), 403)
  assert.equal(await call(b, 'invite', { g }), 403)
  console.log('sessions + isolation OK')
  async function prepare(p, title, amount) {
    await p.fill('[name=title]', title)
    await p.fill('[name=amount]', amount)
    await p.fill('[name=day]', day)
    await p.locator('[name="' + B + '"]').waitFor()
  }
  await Promise.all([prepare(a, '房租', '100.01'), prepare(b, '水电', '10.01')])
  await a.fill('[name="' + A + '"]', '3')
  await a.fill('[name="' + B + '"]', '7')
  await Promise.all(
    [a, b].map(async (p) => {
      await p.getByText('核对并记账').click()
      await p.waitForFunction(
        () => document.querySelector('[name=amount]').value === '',
      )
    }),
  )
  const read = () => call(a, 'book', { g })
  assert.equal((await read()).rows.length, 2)
  const item = {
    g,
    key: uuid(),
    day,
    title: '纸巾',
    amount: 300,
    payer: A,
    weights: { [B]: 1 },
  }
  await Promise.all([call(a, 'post', item), call(a, 'post', item)])
  const rows = (await read()).rows
  assert.equal(rows.length, 3)
  assert.equal(rows.find((x) => x.title === '房租').weights[B], 7)
  assert.equal(
    Object.values(summarize(rows)).reduce((n, x) => n + x.total, 0),
    0,
  )
  console.log('concurrent forms + retries + rounding OK')
  await settle(new Date(first + 'T00:04:59+08:00'))
  assert.equal((await read()).bills.length, 0)
  await settle(new Date(first + 'T00:05:00+08:00'))
  await settle()
  const before = await read()
  assert.equal(before.bills.length, 1)
  await close()
  server = await start()
  assert.deepEqual((await read()).bills, before.bills)
  const { id, debtor, creditor } = before.payments[0]
  assert.equal(debtor, B)
  assert.equal(creditor, A)
  assert.equal(await call(a, 'received', { g, id }), 403)
  assert.equal(await call(a, 'sent', { g, id }), 403)
  await b.reload()
  await b.getByText('标记已转账').click()
  await b.getByText(/已转账 ·/).waitFor()
  const sent = (await read()).payments[0].sent
  await call(b, 'sent', { g, id })
  assert.equal(await call(b, 'received', { g, id }), 403)
  assert.equal(await call(b, 'leave', { g }), 403)
  await call(a, 'post', { ...item, key: uuid() })
  const original = rows.find((x) => x.title === '水电')
  await call(a, 'post', {
    g,
    key: uuid(),
    title: '退款',
    day: today,
    reversal: original.id,
  })
  const adjusted = await read()
  assert.deepEqual(adjusted.bills, before.bills)
  assert.equal(adjusted.rows[0].period, today.slice(0, 7))
  assert.equal(adjusted.rows[1].period, today.slice(0, 7))
  assert.ok(
    Object.values(summarize([original, adjusted.rows[0]])).every(
      (x) => !x.total,
    ),
  )
  assert.equal(adjusted.payments[0].sent, sent)
  await a.reload()
  await a.getByText('测试合租', { exact: true }).click()
  await a.getByText('确认到账').click()
  await a.getByText(/已结清/).waitFor()
  const received = (await read()).payments[0].received
  assert.ok(received)
  await call(a, 'received', { g, id })
  assert.equal((await read()).payments[0].received, received)
  console.log('scheduler + restart + adjustment + receipt OK')
  const buffer = await sharp({
    create: { width: 200, height: 300, channels: 3, background: 'white' },
  })
    .png()
    .toBuffer()
  const upload = () =>
    a
      .locator('input[type=file]')
      .setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer })
  assert.equal(await call(b, 'prepareScan', { g, pid: A }), 403)
  assert.equal(
    await call(b, 'scan', { g, pid: A, data: buffer.toString('base64') }),
    403,
  )
  assert.equal(
    (
      await a.request.post(origin + '/api', {
        data: { op: 'home' },
        headers: { Origin: 'https://other.invalid' },
      })
    ).status(),
    403,
  )
  rejectNext = true
  await upload()
  assert.equal(calls, 0)
  await upload()
  await a.waitForFunction(
    () => document.querySelector('[name=amount]').value === '12.34',
  )
  await upload()
  await a.getByText(/这张图已上传/).waitFor()
  assert.equal((await read()).rows.length, 5)
  rejectNext = true
  await a.getByText('核对并记账').click()
  assert.equal((await read()).rows.length, 5)
  await a.getByText('核对并记账').click()
  await a.waitForFunction(
    () => document.querySelector('[name=amount]').value === '',
  )
  assert.equal((await read()).rows.length, 6)
  const [saved] = (
    await pool.query('select digest from posting where digest is not null')
  ).rows
  assert.deepEqual(
    await call(b, 'post', { ...item, key: uuid(), digest: saved.digest }),
    { alreadyPosted: true },
  )
  mode = '退款'
  await upload()
  await a.getByText(/未能识别/).waitFor()
  assert.equal(await a.inputValue('[name=amount]'), '')
  mode = 'bad'
  assert.equal(
    await call(b, 'scan', { g, pid: B, data: buffer.toString('base64') }),
    403,
  )
  assert.equal(await call(b, 'scan', { g, pid: B, data: 'AAAA' }), 403)
  assert.equal(calls, 4)
  assert.equal((await read()).rows.length, 6)
  console.log('preflight + cancel + confirm + digest dedup + Origin OK')
  console.log('mock vision + duplicate + manual fallback OK')
  assert.equal((await a.request.get(origin + '/health')).status(), 200)
  assert.equal((await a.request.get(origin + '/api/trpc')).status(), 404)
  assert.equal(
    await a.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
  )
  const group = other.g
  const invite = await call(a, 'invite', other)
  await call(b, 'join', { code: invite.code })
  assert.equal(await call(b, 'join', { code: invite.code }), 403)
  const c = await session('c' + user, (await call(a, 'invite', other)).code)
  const book = () => call(a, 'book', other)
  const { me, people } = await book()
  const weights = Object.fromEntries(people.map((p) => [p.pid, 1]))
  const earlier =
    new Date(Date.parse(first) - 65 * 86400000).toISOString().slice(0, 7) +
    '-01'
  assert.ok(
    (
      await call(a, 'post', {
        g: group,
        key: uuid(),
        payer: me.pid,
        title: '补录',
        amount: 1000,
        day: earlier,
        weights,
      })
    ).id,
  )
  await close()
  server = await start()
  const old = await book()
  assert.ok(old.bills.length >= 3)
  assert.equal(old.payments.length, 2)
  for (const [index, r] of old.payments.entries()) {
    const actor = (await call(b, 'book', other)).me.pid === r.debtor ? b : c
    await call(actor, 'sent', { g: group, id: r.id })
    await call(a, 'received', { g: group, id: r.id })
    await a.reload()
    await a.getByText('另一本', { exact: true }).click()
    await a
      .getByText(earlier.slice(0, 7) + ' · ' + (index ? '已结清' : '待结清'))
      .waitFor()
  }
  assert.deepEqual(await call(c, 'leave', other), {})
  assert.equal(await call(c, 'book', other), 403)
  console.log('multi-month catchup + partial and final confirmation + leave OK')
  await c.getByText(/· 退出$/).click()
  await c.locator('[name=login]').waitFor()
  assert.equal(await call(c, 'book', other), 401)
  assert.ok(!(await c.context().cookies()).some((x) => x.name === 'aa'))
  console.log('logout cookie removal OK')
} finally {
  await browser?.close()
  server?.close()
  proxy?.close()
  mock.close()
  await pool.end()
}
