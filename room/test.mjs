import assert from 'node:assert/strict'
import { randomUUID as uuid } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
const adminBase = '/' + (process.env.ADMIN_SLUG || 'admin')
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
  async function session(login, initial) {
    const p = await (
      await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage()
    p.setDefaultTimeout(10000)
    p.on('pageerror', (e) => console.error(e.message))
    p.on('dialog', (d) =>
      rejectNext ? ((rejectNext = false), d.dismiss()) : d.accept(),
    )
    await p.goto(origin)
    await p.fill('[name=login]', login)
    await p.fill('[name=password]', initial || password)

    await p.getByText('进入账本').click()
    await p.getByText(/· 退出$/).waitFor()
    if (initial) {
      await p.getByText('首次登录，请设置新密码').waitFor()
      assert.equal(
        await p.evaluate(
          async () =>
            (
              await fetch('/api', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ op: 'shareSession' }),
              })
            ).status,
        ),
        403,
      )
      await p.fill('[name=password]', password)
      await p.getByText('保存新密码').click()
      await p.getByText('暂无账本，请联系管理员分配。').waitFor()
    }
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
  const manage = await a.context().newPage()
  manage.setDefaultTimeout(9000)
  manage.on('dialog', (d) =>
    d.type() === 'prompt' ? d.accept('测试合租') : d.accept(),
  )
  await manage.goto(origin + adminBase)
  await manage.fill('#login [name=login]', user)
  await manage.fill('#login [name=password]', password)
  await manage.click('#login button')
  await manage.locator('#panel').waitFor()
  async function admin(op, data = {}, p = manage) {
    return p.evaluate(
      async ([base, b]) => {
        const r = await fetch(base + '/api', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(b),
        })
        return r.ok ? await r.json() : r.status
      },
      [adminBase, { op, ...data }],
    )
  }
  await manage.fill('#create input', '测试合租')
  await manage.click('#create button')
  await manage.waitForFunction(
    () => document.querySelector('[name=g]').options.length === 1,
  )
  const g = (await admin('list')).groups[0].id
  assert.ok(
    (await manage.context().cookies()).some(
      (x) => x.name === 'ledgerAdmin' && x.path === adminBase && x.httpOnly,
    ),
  )
  await manage.getByText('删除（归档）').click()
  await manage.getByText('恢复账本').waitFor()
  assert.ok((await admin('list')).groups[0].archived_at)
  await manage.getByText('恢复账本').click()
  await manage.getByText('删除（归档）').waitFor()
  assert.equal((await admin('list')).groups[0].archived_at, null)
  console.log('Admin scoped cookie and browser archive / restore OK')
  await manage.selectOption('#access [name=login]', user)
  await manage.click('[value=assign]')
  await manage.waitForFunction(() =>
    document.querySelector('#accounts').textContent.includes('测试合租'),
  )
  await a.reload()
  await a.locator('[name=amount]').waitFor()
  async function register(login) {
    await manage.fill('#register input', login)
    await manage.click('#register button')
    await manage.locator('#secret').waitFor()
    const pass = await manage.locator('#secret').textContent()
    await manage.click('#hide')
    return session(login, pass)
  }
  const b = await register('b' + user)
  assert.deepEqual((await call(b, 'home')).groups, [])
  for (const op of [
    'list',
    'register',
    'create',
    'assign',
    'remove',
    'revoke',
    'disable',
    'reset',
  ])
    assert.equal(await admin(op, { login: user, g }, b), 401)
  assert.equal((await admin('list')).members.length, 1)
  assert.equal(await admin('login', { login: 'b' + user, password }, b), 403)
  for (const op of ['create', 'invite', 'join', 'register', 'assign', 'remove'])
    assert.equal(await call(b, op, { g }), 403)
  assert.equal(await call(b, 'book', { g }), 403)
  await admin('assign', { login: 'b' + user, g })
  assert.ok(!(await admin('list')).accounts.some((a) => a.pwd || a.password))
  await b.reload()
  await b.locator('[name=amount]').waitFor()
  console.log(
    'admin UI, first password, isolation, legacy enrollment closed OK',
  )
  await a.getByText('刷新', { exact: true }).click()
  const {
      me: { pid: A },
    } = await call(a, 'book', { g }),
    {
      me: { pid: B },
    } = await call(b, 'book', { g })
  const other = await admin('create', { name: '另一本' })
  await admin('assign', { ...other, login: user })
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
  assert.equal((await read()).payments.length, 0)
  await a.reload()
  await a.getByText('测试合租', { exact: true }).click()
  await a.getByText('预览立即结算').click()
  await a.getByText('确认本人账目').waitFor()
  const before = await read()
  assert.equal(before.bills.length, 2)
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
  await call(b, 'post', {
    g,
    key: uuid(),
    title: '退款',
    day: today,
    reversal: original.id,
  })
  const adjusted = await read()
  assert.deepEqual(
    adjusted.bills.map((x) => x.snapshot),
    before.bills.map((x) => x.snapshot),
  )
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
  await a.getByText('确认到账', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal(
    (await read()).bills.find((x) => x.mode === 'batch').state,
    '结算中',
  )
  const period = before.bills.find((x) => x.mode === 'batch').period
  await call(b, 'ack', { g, period })
  await a.getByText('确认本人账目').click()
  await a
    .getByText(/已结清/)
    .first()
    .waitFor()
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
  async function share(p, sealed = false, bad = false) {
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await p.waitForFunction(() => !!navigator.serviceWorker.controller)
    await Promise.all([
      p.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      p.evaluate(
        async ({ b64, sealed, bad }) => {
          let data = Uint8Array.from(atob(b64), (x) => x.charCodeAt(0)),
            action = '/share'
          if (bad) data.fill(0)
          if (sealed) {
            const key = crypto.getRandomValues(new Uint8Array(32)),
              iv = crypto.getRandomValues(new Uint8Array(12))
            const aes = await crypto.subtle.importKey(
              'raw',
              key,
              'AES-GCM',
              false,
              ['encrypt'],
            )
            data = await crypto.subtle.encrypt(
              { name: 'AES-GCM', iv },
              aes,
              data,
            )
            const enc = (x) =>
              btoa(String.fromCharCode(...x))
                .replaceAll('+', '-')
                .replaceAll('/', '_')
                .replaceAll('=', '')
            action += '#sealed=' + enc(key) + '.' + enc(iv)
          }
          const form = document.createElement('form'),
            input = document.createElement('input')
          form.action = action
          form.method = 'POST'
          form.enctype = 'multipart/form-data'
          input.type = 'file'
          input.name = 'receipt'
          const transfer = new DataTransfer()
          transfer.items.add(
            new File([data], 'test.png', { type: 'image/png' }),
          )
          input.files = transfer.files
          form.append(input)
          document.body.append(form)
          form.submit()
        },
        { b64: buffer.toString('base64'), sealed, bad },
      ),
    ])
  }
  const guest = await browser.newPage()
  await guest.goto(origin)
  await share(guest)
  await guest.getByText(/请先登录并完成改密/).waitFor({ timeout: 5000 })
  await guest.close()
  await share(a, false, true)
  await a.getByText(/图片无效或已过期/).waitFor()
  await share(a)
  await a.getByText('丢弃图片').click()
  assert.equal(calls, 0)
  await share(a, true)
  await a.getByText(/使用分享图识别/).waitFor()
  await a.getByText('测试合租', { exact: true }).click()
  await a.getByText('使用分享图识别 · 测试合租').click()
  await a.waitForFunction(
    () => document.querySelector('[name=amount]').value === '12.34',
  )
  console.log(
    'SW navigation: guest rejected, malformed rejected, cancel, encrypted Android fixture, same-origin session OK',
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
  await admin('assign', { ...other, login: 'b' + user })
  const c = await register('c' + user)
  await admin('assign', { ...other, login: 'c' + user })
  assert.deepEqual(await admin('remove', { g, login: 'b' + user }), {
    blocked: true,
  })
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
  assert.equal((await book()).payments.length, 0)
  const { token } = await call(a, 'preview', other)
  const issued = await call(a, 'issue', { ...other, token })
  const old = await book()
  assert.ok(old.bills.length >= 3)
  assert.equal(old.payments.length, 2)
  for (const [index, r] of old.payments.entries()) {
    const actor = (await call(b, 'book', other)).me.pid === r.debtor ? b : c
    await call(actor, 'sent', { g: group, id: r.id })
    await call(a, 'received', { g: group, id: r.id })
    assert.equal(
      (await book()).bills.find((x) => x.period === issued.period).state,
      '结算中',
    )
  }
  for (const p of [a, b, c])
    await call(p, 'ack', { ...other, period: issued.period })
  assert.equal(
    (await book()).bills.find((x) => x.period === issued.period).state,
    '已结清',
  )
  await admin('remove', { ...other, login: 'c' + user })
  await admin('remove', { ...other, login: 'b' + user })
  assert.equal(await call(b, 'book', other), 403)
  assert.equal((await call(b, 'book', { g })).me.pid, B)
  await admin('revoke', { login: 'b' + user })
  assert.equal(await call(b, 'book', { g }), 401)
  assert.ok((await admin('list')).events.some((e) => e.action === 'remove'))
  console.log('remove, retain other session, revoke and audit OK')
  assert.equal(await call(c, 'book', other), 403)
  console.log('multi-month catchup + partial and final confirmation + leave OK')
  await c.getByText(/· 退出$/).click()
  await c.locator('[name=login]').waitFor()
  assert.equal(await call(c, 'book', other), 401)
  assert.ok(!(await c.context().cookies()).some((x) => x.name === 'aa'))
  console.log('logout cookie removal OK')
  const dal = await a.request.get(origin + '/.well-known/assetlinks.json', {
    maxRedirects: 0,
  })
  assert.equal(dal.status(), 200)
  assert.match(dal.headers()['content-type'], /^application\/json/)
  assert.deepEqual(
    await dal.json(),
    JSON.parse(readFileSync('room/assetlinks.json', 'utf8')),
  )
  assert.match(dal.headers()['cache-control'], /no-store/)
  assert.equal(
    (
      await a.request.post(origin + '/share', {
        data: 'empty',
        maxRedirects: 0,
      })
    ).status(),
    303,
  )
  console.log('DAL served directly, no-store and network share rejected OK')
  const profile = mkdtempSync(join(tmpdir(), 'twa-profile-'))
  const openProfile = () =>
    chromium.launchPersistentContext(profile, {
      executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
      args: ['--disable-dev-shm-usage'],
    })
  let ctx = await openProfile()
  try {
    let p = await ctx.newPage()
    await p.goto(origin)
    await p.fill('[name=login]', 'b' + user)
    await p.fill('[name=password]', password)
    await p.getByText('进入账本').click()
    await p.locator('[name=amount]').waitFor()
    await ctx.close()
    await close()
    server = await start()
    ctx = await openProfile()
    p = await ctx.newPage()
    await p.goto(origin)
    await p.locator('[name=amount]').waitFor({ timeout: 9000 })
    assert.equal((await call(p, 'book', { g })).me.pid, B)
    await share(p, true)
    await p.getByText('丢弃图片').waitFor({ timeout: 9000 })
    const tab = await ctx.newPage()
    await tab.goto(origin)
    await tab.locator('[name=amount]').waitFor()
    await call(tab, 'logout')
    await call(tab, 'login', { login: user, password })
    p.on('dialog', (d) => d.accept())
    await p.getByText(/使用分享图识别/).click()
    await p.getByText(/未能识别/).waitFor({ timeout: 6000 })
    assert.equal(calls, 4)
    console.log(
      'browser profile + server restart + share reopen + cross-account rejection OK',
    )
    await call(tab, 'logout')
    await call(tab, 'login', { login: 'b' + user, password })
    await pool.query(
      "update ticket set expires=now()-interval '1 second' where login=$1",
      ['b' + user],
    )
    assert.equal(await call(tab, 'book', { g }), 401)
    await call(tab, 'login', { login: 'b' + user, password })
    await admin('disable', { login: 'b' + user })
    assert.equal(await call(tab, 'book', { g }), 401)
    assert.equal(await call(tab, 'login', { login: 'b' + user, password }), 403)
    await admin('enable', { login: 'b' + user })
    assert.equal(await call(tab, 'book', { g }), 401)
    console.log('expired and disabled sessions invalidated OK')
  } finally {
    await ctx.close()
    rmSync(profile, { recursive: true, force: true })
  }
} finally {
  await browser?.close()
  server?.close()
  proxy?.close()
  mock.close()
  await pool.end()
}
