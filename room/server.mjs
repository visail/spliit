import {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
  randomUUID as uuid,
} from 'node:crypto'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import { promisify } from 'node:util'
import { z } from 'zod'
import { check, entries, local, pool, post, settle, tx } from './books.mjs'
import { date, enabled, scan, title } from './vision.mjs'

const env = process.env,
  origin = new URL(env.APP_ORIGIN)
check(
  origin.protocol === 'https:' ||
    ['localhost', '127.0.0.1'].includes(origin.hostname),
)
const token = () => randomBytes(32).toString('hex')
const hash = (s) => createHash('sha256').update(s).digest('hex')
const loginName = z.string().regex(/^[\p{L}0-9_-]{1,24}$/u)
const derive = async (password, salt = token()) =>
  salt +
  ':' +
  (
    await promisify(scrypt)(
      z.string().min(12).max(128).parse(password),
      salt,
      64,
      { N: 32768, maxmem: 64 * 1024 * 1024 },
    )
  ).toString('hex')
async function add(q, name, g, owner) {
  const pid = uuid()
  await q(
    'insert into "Participant"(id,name,"groupId") values($1,$2,$3)',
    pid,
    name,
    g,
  )
  await q(
    'insert into member(pid,g,login,owner) values($1,$2,$3,$4)',
    pid,
    g,
    name,
    owner,
  )
  return { g }
}
async function api(q, b, req, res) {
  const sid = hash(
    req.headers.cookie?.match(/(?:^|; )aa=([a-f0-9]{64})(?:;|$)/)?.[1] || '',
  )
  let user = (
    await q('select login from ticket where token=$1 and expires>now()', sid)
  )[0]?.login
  async function sign(login) {
    await q('delete from ticket where token=$1', sid)
    const value = token()
    await q(
      "insert into ticket values($1,$2,now()+interval '12 hours')",
      hash(value),
      login,
    )
    res.setHeader(
      'Set-Cookie',
      'aa=' +
        value +
        '; Max-Age=43200; HttpOnly; SameSite=Strict; Path=/' +
        (origin.protocol === 'https:' ? '; Secure' : ''),
    )
  }
  if (b.op === 'login') {
    const name = loginName.parse(b.login)
    const [{ pwd } = {}] = await q(
      'select pwd from account where login=$1',
      name,
    )
    const actual = await derive(b.password, pwd?.split(':')[0])
    check(pwd && timingSafeEqual(Buffer.from(actual), Buffer.from(pwd)))
    await sign(name)
    return {}
  }
  if (b.op === 'join') {
    const [invite] = await q(
      'delete from invitation where token=$1 and expires>now() returning g',
      hash(b.code),
    )
    check(invite)
    if (!user) {
      user = loginName.parse(b.login)
      await q(
        'insert into account values($1,$2)',
        user,
        await derive(b.password),
      )
      await sign(user)
    }
    await q('select id from "Group" where id=$1 for update', invite.g)
    check((await q('select pid from member where g=$1', invite.g)).length < 50)
    return add(q, user, invite.g, false)
  }
  if (b.op === 'logout') {
    res.setHeader(
      'Set-Cookie',
      'aa=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/' +
        (origin.protocol === 'https:' ? '; Secure' : ''),
    )
    await q('delete from ticket where token=$1', sid)
    return {}
  }
  if (!user && b.op !== 'home') {
    res.statusCode = 401
    throw Error()
  }
  check(user)
  if (b.op === 'home')
    return {
      user,
      admin: user === env.ADMIN_LOGIN,
      groups: await q(
        'select g,name from member join "Group" on id=g where active and login=$1 order by name',
        user,
      ),
    }
  if (b.op === 'create') {
    check(user === env.ADMIN_LOGIN)
    const id = uuid()
    await q(
      `insert into "Group"(id,name,currency,"currencyCode") values($1,$2,'¥','CNY')`,
      id,
      title.parse(b.name),
    )
    return add(q, user, id, true)
  }
  const g = z.uuid().parse(b.g)
  check(
    (
      await q(
        'select id from "Group" where id=$1 and exists(select 1 from member where g=$1 and active and login=$2) for update',
        g,
        user,
      )
    ).length,
  )
  const people = await q('select * from member where g=$1 order by login', g)
  const me = people.find((p) => p.active && p.login === user)
  check(me)
  switch (b.op) {
    case 'book':
      return {
        me,
        people,
        vision: enabled(),
        rows: await entries(q, g),
        bills: await q(
          'select * from statement_aa where g=$1 order by period desc',
          g,
        ),
        payments: await q('select * from transfer where g=$1', g),
      }
    case 'invite': {
      check(me.owner)
      const code = token()
      await q(
        "insert into invitation values($1,$2,now()+interval '24 hours')",
        hash(code),
        g,
      )
      return { code, g }
    }
    case 'leave': {
      check(!me.owner)
      check(
        !(
          await q(
            'select id from transfer where g=$1 and received is null and $2 in (debtor,creditor)',
            g,
            me.pid,
          )
        ).length,
      )
      const closed = (
        await q('select max(period) m from statement_aa where g=$1', g)
      )[0].m
      check(
        !(await entries(q, g)).some(
          (x) =>
            (!closed || x.period > closed) &&
            (x.payer === me.pid || me.pid in x.weights),
        ),
      )
      await q('update member set active=false where pid=$1', me.pid)
      return {}
    }
    case 'post': {
      z.uuid().parse(b.key)
      title.parse(b.title)
      date.parse(b.day)
      z.string()
        .regex(/^[a-f0-9]{64}$/)
        .optional()
        .parse(b.digest)
      // The group row is locked above, including competing submissions by roommates.
      if (
        b.digest &&
        (
          await q(
            'select 1 from posting p join "Expense" e using(id) where e."groupId"=$1 and p.digest=$2 and not exists(select 1 from posting x where x.reversal=p.id) limit 1',
            g,
            b.digest,
          )
        ).length
      )
        return { alreadyPosted: true }
      return post(q, g, me, b, people)
    }
    case 'sent':
    case 'received': {
      const sent = b.op === 'sent'
      const [r] = await q(
        'select * from transfer where g=$1 and id=$2',
        g,
        z.uuid().parse(b.id),
      )
      check(r && (sent ? r.debtor === me.pid : r.creditor === me.pid && r.sent))
      const field = sent ? 'sent' : 'received'
      await q(
        'update transfer set ' +
          field +
          '=coalesce(' +
          field +
          ',now()) where id=$1',
        r.id,
      )
      return {}
    }
    case 'prepareScan':
      check(enabled() && b.pid === me.pid)
      return { ready: true }
    case 'scan': {
      check(b.pid === me.pid)
      check(enabled())
      await q('select pg_advisory_xact_lock(82004)')
      const [quota] = await q(
        `select count(*) filter(where pid=$1 and scanned>now()-interval '1 minute') burst,count(*) daily from scans where scanned>now()-interval '24 hours'`,
        me.pid,
      )
      check(+quota.burst < 3 && +quota.daily < 60)
      check(typeof b.data === 'string' && b.data.length <= 2796204)
      const digest = hash(b.data)
      const repeat =
        (
          await q(
            'select 1 from scans join member using(pid) where g=$1 and digest=$2 limit 1',
            g,
            digest,
          )
        ).length > 0
      await q('insert into scans(pid,digest) values($1,$2)', me.pid, digest)
      return { repeat, scan: true }
    }
    default:
      check(false)
  }
}
const assets = new Map(
  [
    ['/', 'room/index.html', 'text/html; charset=utf-8'],
    ['/app.js', 'build/app.js', 'text/javascript'],
    ['/style.css', 'build/style.css', 'text/css'],
    [
      '/manifest.webmanifest',
      'room/manifest.webmanifest',
      'application/manifest+json',
    ],
    ['/sw.js', 'room/sw.js', 'text/javascript'],
    ['/logo.svg', 'public/logo.svg', 'image/svg+xml'],
    ...[192, 512].map((n) => [
      '/android-chrome-' + n + 'x' + n + '.png',
      'public/android-chrome-' + n + 'x' + n + '.png',
      'image/png',
    ]),
  ].map(([url, file, type]) => [url, { body: readFileSync(file), type }]),
)
let count = 0,
  auth = 0,
  busy = 0
setInterval(() => {
  count = auth = 0
}, 60000).unref()
export async function start(port = 3000) {
  await pool.query(readFileSync('room/schema.sql', 'utf8'))
  await tx(async (q) => {
    await q('select pg_advisory_xact_lock(82003)')
    if (!(await q('select 1 from account limit 1')).length)
      await q(
        'insert into account values($1,$2)',
        loginName.parse(env.ADMIN_LOGIN),
        await derive(env.ADMIN_PASSWORD),
      )
    check(
      (await q('select 1 from account where login=$1', env.ADMIN_LOGIN)).length,
    )
  })
  await settle()
  let ready = true,
    running = false
  const timer = setInterval(async () => {
    if (running) return
    running = true
    try {
      await settle()
      await pool.query(
        'delete from ticket where expires<now();delete from invitation where expires<now()',
      )
      ready = true
    } catch {
      ready = false
      console.error('月结检查失败')
    } finally {
      running = false
    }
  }, 15000)
  const server = http.createServer(
    { requestTimeout: 20000, headersTimeout: 10000 },
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      )
      res.setHeader('X-Content-Type-Options', 'nosniff')
      try {
        if (req.method === 'GET') {
          if (req.url === '/health') {
            check(ready)
            await pool.query('select 1')
            return res.end('ok')
          }
          const asset = assets.get(req.url)
          if (!asset) {
            res.statusCode = 404
            return res.end()
          }
          res.setHeader('Content-Type', asset.type)
          return res.end(asset.body)
        }
        check(
          req.method === 'POST' &&
            req.url === '/api' &&
            req.headers.origin === origin.origin &&
            req.headers['content-type'] === 'application/json' &&
            ++count <= 300 &&
            +req.headers['content-length'] <= 2810000,
        )
        let raw = ''
        req.setEncoding('utf8')
        for await (const piece of req) raw += piece
        const b = JSON.parse(raw)
        check(b.op === 'scan' || raw.length < 16384)
        if (['login', 'join'].includes(b.op)) check(++auth <= 20)
        let result = await tx((q) => api(q, b, req, res))
        if (result.scan) {
          check(busy < 2)
          busy++
          try {
            result = { ...(await scan(b.data)), repeat: result.repeat }
          } finally {
            busy--
          }
        }
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(result))
      } catch {
        if (res.statusCode !== 401) res.statusCode = 403
        res.end('{}')
      }
    },
  )
  server.maxConnections = 64
  server.on('close', () => clearInterval(timer))
  return server.listen(port)
}
if (process.argv[1]?.endsWith('/server.mjs')) await start()
