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
import {
  batch,
  blocks,
  check,
  entries,
  ledger,
  local,
  pool,
  post,
  settle,
  tx,
} from './books.mjs'
import { metadata, overview, personalRows } from './mobile.mjs'
import { monthly, resumeMonthly, sweepMonthly } from './monthly.mjs'
import { appOrigin } from './origin.mjs'
import { presets } from './presets.mjs'
import { reconcile } from './reconcile.mjs'
import { prefix } from './slug.mjs'
import { date, enabled, scan, title } from './vision.mjs'

const base = prefix(process.env.ADMIN_SLUG)

const env = process.env,
  origin = new URL(appOrigin(env.APP_ORIGIN, { localTest: true }))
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
async function administrate(q, b, user) {
  check(user === env.ADMIN_LOGIN)
  if (b.op === 'list')
    return {
      accounts: await q(
        'select login,temporary,disabled from account order by login',
      ),
      groups: await q(
        'select id,name,archived_at,(select count(*) from statement_aa s where s.g="Group".id) as snapshots from "Group" order by name',
      ),
      members: await q('select g,login,active from member'),
      events: await q(
        'select actor,action,subject,g,changed from access_audit order by id desc limit 30',
      ),
    }
  let subject = null,
    g = null,
    temporary
  if (['archive', 'restore'].includes(b.op)) {
    g = z.uuid().parse(b.g)
    const [group] = await q(
      'select name,archived_at from "Group" where id=$1 for update',
      g,
    )
    check(
      group &&
        group.name === b.name &&
        !!group.archived_at === (b.op === 'restore'),
    )
    if (b.op === 'restore') await resumeMonthly(q, g)
    if (b.op === 'archive' && (await blocks(q, g))) return { blocked: true }
    await q(
      'update "Group" set archived_at=case when $2 then now() else null end where id=$1',
      g,
      b.op === 'archive',
    )
  } else if (b.op === 'create') {
    g = uuid()
    await q(
      `insert into "Group"(id,name,currency,"currencyCode") values($1,$2,'¥','CNY')`,
      g,
      title.parse(b.name),
    )
  } else {
    subject = loginName.parse(b.login)
    if (b.op === 'register' || b.op === 'reset') {
      check(subject !== user)
      temporary = randomBytes(18).toString('base64url')
      const pwd = await derive(temporary)
      if (b.op === 'register')
        await q(
          "insert into account(login,pwd,temporary,valid_until) values($1,$2,true,now()+interval '24 hours')",
          subject,
          pwd,
        )
      else {
        check(
          (
            await q(
              "update account set pwd=$2,temporary=true,valid_until=now()+interval '24 hours' where login=$1 returning login",
              subject,
              pwd,
            )
          ).length,
        )
        await q('delete from ticket where login=$1', subject)
      }
    } else if (['disable', 'enable', 'revoke'].includes(b.op)) {
      check(user !== subject)
      check(
        (
          await q(
            'select login from account where login=$1 for update',
            subject,
          )
        ).length,
      )
      if (b.op !== 'revoke')
        await q(
          'update account set disabled=$2 where login=$1',
          subject,
          b.op === 'disable',
        )
      await q('delete from ticket where login=$1', subject)
    } else {
      check(['assign', 'remove'].includes(b.op))
      g = z.uuid().parse(b.g)
      check(
        (
          await q(
            'select id from "Group" where id=$1 and archived_at is null for update',
            g,
          )
        ).length,
      )
      const [member] = await q(
        'select pid,active from member where login=$1 and g=$2',
        subject,
        g,
      )
      if (b.op === 'assign') {
        check(!member?.active)
        check(
          (await q('select pid from member where active and g=$1', g)).length <
            50,
        )
        if (member)
          await q('update member set active=true where pid=$1', member.pid)
        else await add(q, subject, g, false)
      } else {
        check(member?.active)
        const { pid } = member
        if (await blocks(q, g, pid)) return { blocked: true }
        await q('update member set active=false where pid=$1', pid)
      }
    }
  }
  await q(
    'insert into access_audit(actor,action,subject,g) values($1,$2,$3,$4)',
    user,
    b.op,
    subject,
    g,
  )
  return { temporary, g }
}
async function api(q, b, req, res) {
  const admin = req.url === base + '/api'
  const name = admin ? 'ledgerAdmin' : 'aa'
  const sid = hash(
    req.headers.cookie?.match(
      new RegExp('(?:^|; )' + name + '=([a-f0-9]{64})(?:;|$)'),
    )?.[1] || '',
  )
  const cookie = (value, age) =>
    res.setHeader(
      'Set-Cookie',
      name +
        '=' +
        value +
        '; Max-Age=' +
        age +
        '; HttpOnly; SameSite=Strict; Path=' +
        (admin ? base : '/') +
        (origin.protocol === 'https:' ? '; Secure' : ''),
    )
  async function sign(login, temporary = false) {
    await q('delete from ticket where token=$1', sid)
    const value = token(),
      age = temporary ? 900 : admin ? 3600 : 2592000
    await q(
      "insert into ticket(token,login,expires,management,admin_scope) values($1,$2,now()+$3*interval '1 second',$4,$5)",
      hash(value),
      login,
      age,
      admin,
      admin ? hash(base) : null,
    )
    cookie(value, age)
  }
  if (b.op === 'login') {
    const login = loginName.parse(b.login)
    const [a] = await q(
      'select pwd,temporary from account where login=$1 and not disabled and (valid_until is null or valid_until>now()) for update',
      login,
    )
    const actual = await derive(b.password, a?.pwd.split(':')[0])
    check(a && timingSafeEqual(Buffer.from(actual), Buffer.from(a.pwd)))
    if (admin) check(login === env.ADMIN_LOGIN && !a.temporary)
    await sign(login, a.temporary)
    return {}
  }
  if (b.op === 'logout') {
    await q('delete from ticket where token=$1 and management=$2', sid, admin)
    cookie('', 0)
    return {}
  }
  const [a] = await q(
    'select login,temporary from ticket join account using(login) where token=$1 and management=$2 and admin_scope is not distinct from $3 and expires>now() and not disabled and (valid_until is null or valid_until>now())',
    sid,
    admin,
    admin ? hash(base) : null,
  )
  if (!a) {
    if (b.op !== 'home') res.statusCode = 401
    throw Error()
  }
  const user = a.login
  if (admin) return administrate(q, b, user)
  if (a.temporary) {
    if (['home', 'mobileHome'].includes(b.op))
      return { user, change: true, groups: [] }
    check(b.op === 'change')
    const [old] = await q(
      'select pwd from account where login=$1 and temporary and exists(select 1 from ticket where token=$2) for update',
      user,
      sid,
    )
    check(old && (await derive(b.password, old.pwd.split(':')[0])) !== old.pwd)
    check((await q('select 1 from ticket where token=$1', sid)).length)
    await q(
      'update account set pwd=$2,temporary=false,valid_until=null where login=$1',
      user,
      await derive(b.password),
    )
    await q('delete from ticket where login=$1', user)
    await sign(user)
    return {}
  }
  if (b.op === 'notices') {
    return {
      notices: await q(
        `select n.id,n.g,n.period,g.name,n.read_at,
    to_char(n.created at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI') as issued
    from settlement_notice n join member m on m.g=n.g and m.pid=n.pid
    join "Group" g on g.id=n.g
    where m.login=$1 and m.active and g.archived_at is null
    order by n.created desc,n.id desc`,
        user,
      ),
    }
  }
  if (b.op === 'mobileHome') return overview(q, user)
  if (b.op === 'shareSession') return { scope: hash('share-only:' + sid) }
  if (b.op === 'home')
    return {
      user,
      groups: await q(
        'select g,name from member join "Group" on id=g where archived_at is null and active and login=$1 order by name',
        user,
      ),
    }
  const g = z.uuid().parse(b.g)
  check(
    (
      await q(
        'select id from "Group" where id=$1 and archived_at is null and exists(select 1 from member where g=$1 and active and login=$2) for update',
        g,
        user,
      )
    ).length,
  )
  const people = await q('select * from member where g=$1 order by login', g)
  const me = people.find((p) => p.active && p.login === user)
  check(me)
  switch (b.op) {
    case 'presets':
    case 'savePreset':
    case 'applyPreset':
    case 'deletePreset':
      return presets(q, g, me, b)
    case 'searchRows':
    case 'exportRows':
      return reconcile(q, g, me, people, b)
    case 'monthly':
    case 'saveMonthly':
    case 'toggleMonthly':
    case 'confirmMonthly':
      return monthly(q, g, me, people, b)
    case 'preview':
    case 'issue':
    case 'ack':
      return batch(q, g, me, b)
    case 'readNotice':
    case 'mobileBook':
    case 'book': {
      let focus
      if (b.op === 'readNotice') {
        const [n] = await q(
          'update settlement_notice set read_at=coalesce(read_at,now()) where id=$1 and pid=$2 and g=$3 returning period',
          z.uuid().parse(b.id),
          me.pid,
          g,
        )
        check(n)
        focus = n.period
      }
      const l = await ledger(q, g)
      const rows = (await entries(q, g)).map((x) => ({
        ...x,
        state: l.state(x.id),
      }))
      return {
        me,
        people,
        vision: enabled(),
        focus,
        rows: b.op === 'book' ? rows : personalRows(rows, me.pid),
        bills: l.bills,
        payments: l.payments,
      }
    }
    case 'post': {
      z.uuid().parse(b.key)
      ;[b.kind, b.memo] = metadata(b.kind, b.memo)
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
    [base, 'room/admin.html', 'text/html; charset=utf-8'],
    [base + '/app.js', 'room/admin.js', 'text/javascript'],
    [
      '/.well-known/assetlinks.json',
      'room/assetlinks.json',
      'application/json',
    ],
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
  ].map(([url, file, type]) => [
    url,
    {
      body:
        file === 'room/admin.html'
          ? readFileSync(file, 'utf8').replaceAll('/admin/', base + '/')
          : readFileSync(file),
      type,
    },
  ]),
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
    await q(
      'delete from ticket where management and admin_scope is distinct from $1',
      hash(base),
    )
    if (!(await q('select 1 from account limit 1')).length)
      await q(
        'insert into account(login,pwd) values($1,$2)',
        loginName.parse(env.ADMIN_LOGIN),
        await derive(env.ADMIN_PASSWORD),
      )
    check(
      (await q('select 1 from account where login=$1', env.ADMIN_LOGIN)).length,
    )
  })
  await settle()
  await sweepMonthly()
  let ready = true,
    running = false
  const timer = setInterval(async () => {
    if (running) return
    running = true
    try {
      await settle()
      await sweepMonthly()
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
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      )
      res.setHeader('X-Content-Type-Options', 'nosniff')
      try {
        if (req.url === '/share' && ['GET', 'POST'].includes(req.method)) {
          res.writeHead(303, { Location: '/#invalid' })
          return res.end()
        }
        if (req.method === 'GET') {
          if (req.url === '/capabilities') {
            res.setHeader('Content-Type', 'application/json')
            return res.end(JSON.stringify({ flexibleSettlement: true }))
          }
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
            ['/api', base + '/api'].includes(req.url) &&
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
        if (['login', 'change'].includes(b.op)) check(++auth <= 20)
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
