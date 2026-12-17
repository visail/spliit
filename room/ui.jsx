import { Button as B } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input as I } from '@/components/ui/input'
import { NextIntlClientProvider, useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import messages from '../messages/zh-CN.json'
import { clearShare, receiveShare, takeShare } from './shares'

const money = (x) => '¥' + (x / 100).toFixed(2)
const today = () => new Date(Date.now() + 28800000).toISOString().slice(0, 10)
const time = (x) =>
  new Date(x).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })
async function api(op, data = {}) {
  const r = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, op }),
  })
  if (r.status === 401) {
    clearShare()
    location.reload()
  }
  if (!r.ok) throw Error()
  return r.json()
}
function App() {
  const t = useTranslations('Room')
  const [home, H] = useState(),
    [g, G] = useState(''),
    [book, S] = useState(),
    [msg, M] = useState(''),
    [share, pending] = useState(null)
  const lock = useRef(false),
    generation = useRef(0)
  async function refresh(id) {
    const current = ++generation.current
    const h = await api('home')
    const selected = id ? h.groups.find((x) => x.g === id)?.g : h.groups[0]?.g
    if (id && !selected) discard()
    const data = selected ? await api('book', { g: selected }) : null
    if (current !== generation.current) return
    H(h)
    G(selected || '')
    S(data)
  }
  useEffect(() => {
    receiveShare().then(pending)
    refresh().catch(() => H(null))
    const clear = () => {
      pending(null)
      navigator.serviceWorker?.controller?.postMessage({ op: 'forget' })
    }
    const restore = (e) => {
      if (e.persisted) location.reload()
    }
    addEventListener('pageshow', restore)
    addEventListener('pagehide', clear)
    return () => {
      removeEventListener('pagehide', clear)
      removeEventListener('pageshow', restore)
    }
  }, [])
  useEffect(() => {
    if (!g) return
    let disposed = false
    async function recheck() {
      if (disposed || lock.current || document.hidden) return
      const gen = generation.current
      try {
        const next = await api('book', { g })
        if (!disposed && !lock.current && gen === generation.current) S(next)
      } catch {
        if (!disposed && gen === generation.current) {
          S(null)
          G('')
          H(null)
          discard()
          refresh().catch(() => location.reload())
        }
      }
    }
    const timer = setInterval(recheck, 30000)
    document.addEventListener('visibilitychange', recheck)
    return () => {
      disposed = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [g])
  function discard() {
    pending(null)
    clearShare()
  }
  useEffect(() => {
    if (typeof share === 'number') {
      const timer = setTimeout(discard, Math.max(0, share - Date.now()))
      return () => clearTimeout(timer)
    }
  }, [share])
  async function run(op, data = {}, after) {
    if (['logout', 'login', 'change'].includes(op)) discard()
    if (lock.current) return
    lock.current = true
    M('')
    try {
      const r = await api(op, { g, ...data })
      if (op === 'preview') {
        if (!r.count) {
          M('暂无待结算流水')
          return
        }
        const lines = [
          r.first + ' 至 ' + r.last + ' · ' + r.count + ' 笔',
          ...Object.entries(r.balances).map(
            ([id, v]) =>
              name(id) +
              ' 实付 ' +
              money(v.paid) +
              ' 应摊 ' +
              money(v.paidFor) +
              ' 净额 ' +
              money(v.total),
          ),
          ...r.plan.map(
            (v) => name(v.from) + ' → ' + name(v.to) + ' ' + money(v.amount),
          ),
          '仅记录结算，不自动转款。确认发起？',
        ]
        if (!confirm(lines.join('\n'))) return
        const issued = await api('issue', { g, token: r.token })
        if (issued.stale) {
          M('流水已变化，请重新预览并确认')
          return
        }
      }
      if (r.alreadyPosted) {
        M(t('alreadyPosted'))
        return
      }
      if (op === 'logout') {
        location.reload()
        return
      }
      await refresh(r.g || g)
      after?.()
      M(t('saved'))
    } catch {
      M(t('error'))
    } finally {
      lock.current = false
    }
  }
  function submit(op) {
    return (e) => {
      e.preventDefault()
      const form = e.currentTarget
      const d = Object.fromEntries(new FormData(form))
      run(op, d, () => form.reset())
    }
  }
  const name = (id) => book.people.find((x) => x.pid === id)?.login
  return (
    <>
      <header>
        <img width="36" src="/logo.svg" />
        <h1>{t('brand')}</h1>
        {home && (
          <B variant="outline" onClick={() => run('logout')}>
            {home.user} · {t('exit')}
          </B>
        )}
      </header>
      {msg && <output onClick={() => M('')}>{msg} ×</output>}
      {home === null && (
        <Card>
          <h2>{t('login')}</h2>
          <form onSubmit={submit('login')}>
            <I required name="login" placeholder={t('account')} />
            <I
              required
              type="password"
              minLength={12}
              name="password"
              placeholder={t('password')}
            />

            <B>{t('enter')}</B>
          </form>
        </Card>
      )}
      {typeof share === 'string' && <p role="alert">{t(share)}</p>}
      {home?.change && (
        <Card>
          <h2>{t('mustChange')}</h2>
          <form onSubmit={submit('change')}>
            <I
              name="password"
              autoComplete="new-password"
              type="password"
              minLength={12}
              maxLength={128}
              required
              placeholder={t('password')}
            />
            <B>{t('change')}</B>
          </form>
        </Card>
      )}
      {home && !home.change && (
        <>
          <nav>
            {home.groups.map((x) => (
              <B
                key={x.g}
                variant={g === x.g ? 'default' : 'outline'}
                onClick={() => refresh(x.g).catch(() => M(t('error')))}
              >
                {x.name}
              </B>
            ))}
            <B
              variant="outline"
              onClick={() => refresh(g).catch(() => location.reload())}
            >
              {t('refresh')}
            </B>
          </nav>
          {!g && <Card>{t('noBooks')}</Card>}
          {typeof share === 'number' && (
            <Card>
              <strong>{t('incoming')}</strong>
              <p>{book?.vision ? t('chooseBook') : t('noVision')}</p>
              <B variant="outline" onClick={discard}>
                {t('discard')}
              </B>
            </Card>
          )}
          {book && (
            <>
              <Entry
                label={home.groups.find((x) => x.g === g)?.name}
                key={g}
                {...{ book, g, run, t, share, discard }}
              />
              <h2>对账与结算</h2>
              <p>月报只出账，可合并多个月份。结算中或已结清的流水不再计入。</p>
              <B onClick={() => run('preview')}>预览立即结算</B>
              {!book.bills.length && <p>{t('pending')}</p>}
              {book.bills.map(
                ({ period, snapshot, mode, state, waiting = [] }) => {
                  const ps = book.payments.filter((x) => x.period === period)
                  return (
                    <Card key={period}>
                      <details open={state === '结算中'}>
                        <summary>
                          {mode === 'batch'
                            ? '结算批次 ' + period.slice(1, 9)
                            : period +
                              (mode === 'report' ? ' 月报' : ' 旧制月结')}{' '}
                          · {state} · {snapshot.rows.length} 笔
                        </summary>
                        {!!waiting.length && (
                          <p>待本人确认 · {waiting.map(name).join('、')}</p>
                        )}
                        {waiting.includes(book.me.pid) && (
                          <B
                            onClick={() =>
                              confirm(
                                '仅确认本人账目，到账须单独登记。确认核对无误？',
                              ) && run('ack', { period })
                            }
                          >
                            确认本人账目
                          </B>
                        )}
                        {mode === 'batch' && (
                          <p>
                            发起人 {name(snapshot.actor)} ·{' '}
                            {snapshot.rows.map((x) => x.day).sort()[0]} 至{' '}
                            {snapshot.rows
                              .map((x) => x.day)
                              .sort()
                              .at(-1)}
                          </p>
                        )}
                        <table>
                          <thead>
                            <tr>
                              {['person', 'paid', 'share', 'net'].map((k) => (
                                <th key={k}>{t(k)}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {Object.entries(snapshot.balances).map(
                              ([id, x]) => (
                                <tr key={id}>
                                  <td>{name(id)}</td>
                                  <td>{money(x.paid)}</td>
                                  <td>{money(x.paidFor)}</td>
                                  <td>{money(x.total)}</td>
                                </tr>
                              ),
                            )}
                          </tbody>
                        </table>
                        {ps.map((p) => (
                          <article key={p.id}>
                            <strong>
                              {name(p.debtor)} → {name(p.creditor)}　
                              {money(p.cents)}
                            </strong>
                            {p.sent && (
                              <p>
                                {t('sent')} · {time(p.sent)}
                              </p>
                            )}
                            {p.received && (
                              <p>
                                {t('received')} · {time(p.received)}
                              </p>
                            )}
                            {!p.sent && p.debtor === book.me.pid && (
                              <B
                                onClick={() =>
                                  confirm(t('record')) &&
                                  run('sent', { id: p.id })
                                }
                              >
                                {t('send')}
                              </B>
                            )}
                            {p.sent &&
                              !p.received &&
                              p.creditor === book.me.pid && (
                                <B
                                  onClick={() =>
                                    confirm(t('record')) &&
                                    run('received', { id: p.id })
                                  }
                                >
                                  {t('receive')}
                                </B>
                              )}
                          </article>
                        ))}
                      </details>
                    </Card>
                  )
                },
              )}
              <h2>{t('history')}</h2>
              {book.rows.map((x) => (
                <Card key={x.id}>
                  <strong>
                    {x.reversal ? t('reverse') + ' · ' : ''}
                    {x.title}　{money(x.amount)}
                  </strong>
                  <p>
                    {x.day} · {name(x.payer)} {t('paid')} · {x.period}{' '}
                    {t('period')} · {x.state}
                  </p>
                  <p>
                    {Object.entries(x.weights)
                      .map(([id, v]) => name(id) + ' × ' + v)
                      .join(' / ')}
                  </p>
                  <details>
                    <summary>{t('audit')}</summary>
                    <small>
                      {name(x.actor)} · {time(x.createdAt)} · {x.id}{' '}
                      {x.reversal && '↩ ' + x.reversal}
                    </small>
                    {!x.reversal &&
                      !book.rows.some((y) => y.reversal === x.id) &&
                      (book.me.owner || book.me.pid === x.actor) && (
                        <B
                          variant="outline"
                          onClick={() => {
                            const title = prompt(t('reason'))
                            if (title)
                              run('post', {
                                key: crypto.randomUUID(),
                                reversal: x.id,
                                title,
                                day: today(),
                              })
                          }}
                        >
                          {t('reverse')}
                        </B>
                      )}
                  </details>
                </Card>
              ))}
            </>
          )}
        </>
      )}
      <footer>Spliit · MIT · {t('note')}</footer>
    </>
  )
}
function Entry({ label, book, g, run, t, share, discard }) {
  const form = useRef(),
    key = useRef(crypto.randomUUID())
  const [status, set] = useState(''),
    [digest, D] = useState(),
    [busy, L] = useState(false)
  const people = book.people.filter((x) => x.active)
  async function scan(e) {
    const shared = !e
    let file = e?.target.files[0]
    if (e) e.target.value = ''
    if (
      (!file && !shared) ||
      !confirm([book.me.login + ' · ' + label, t('sendImage')].join('\n'))
    ) {
      if (shared) discard()
      return
    }
    L(true)
    D()
    set(t('reading'))
    const f = form.current
    f.amount.value = f.title.value = ''
    try {
      if (shared) {
        try {
          file = await takeShare()
        } finally {
          discard()
        }
      }
      if (!file || file.size > 2097152) throw Error()
      const pid = book.me.pid
      await api('prepareScan', { g, pid })
      if (form.current !== f) return
      const reader = new FileReader()
      const data = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result.split(',')[1])
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      if (form.current !== f) return
      const r = await api('scan', { g, data, pid })
      if (form.current !== f) return
      f.amount.value = (r.amount / 100).toFixed(2)
      f.title.value = r.title
      f.day.value = r.day
      D(r.digest)
      set((r.repeat ? t('repeat') : '') + t('verify'))
    } catch {
      set(t('manual'))
    } finally {
      L(false)
    }
  }
  return (
    <Card>
      <h2>{t('add')}</h2>
      {typeof share === 'number' && book.vision && (
        <B disabled={busy} onClick={() => scan()}>
          {t('scanShared')} · {label}
        </B>
      )}
      {book.vision && (
        <details>
          <summary>{t('image')}</summary>
          <p>{t('privacy')}</p>
          <I
            disabled={busy}
            type="file"
            data-room-scan="ready"
            accept="image/png,image/jpeg,image/webp"
            onChange={scan}
          />
        </details>
      )}
      <strong role="status">{status}</strong>
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault()
          const d = Object.fromEntries(new FormData(form.current))
          const weights = Object.fromEntries(
            people.filter((x) => +d[x.pid] > 0).map((x) => [x.pid, +d[x.pid]]),
          )
          const summary = people
            .filter((x) => weights[x.pid])
            .map((x) => x.login + ' × ' + weights[x.pid])
            .join(' / ')
          if (!summary) return set(t('choose'))
          if (
            confirm(
              [
                d.title,
                d.day,
                people.find((x) => x.pid === d.payer).login +
                  ' ' +
                  t('paid') +
                  ' ¥' +
                  d.amount,
                summary,
                t('confirm'),
              ].join('\n'),
            )
          )
            run(
              'post',
              {
                ...d,
                amount: Math.round(+d.amount * 100),
                digest,
                key: key.current,
                weights,
              },
              () => {
                key.current = crypto.randomUUID()
                form.current.reset()
                D()
                set('')
              },
            )
        }}
      >
        <I
          name="title"
          required
          maxLength={60}
          placeholder={t('description')}
        />
        <section>
          <I
            name="amount"
            type="number"
            required
            min="0.01"
            max="1000000"
            step="0.01"
            placeholder={t('price')}
          />
          <I
            name="day"
            type="date"
            required
            defaultValue={today()}
            max={today()}
          />
        </section>
        <label>
          {t('payer')}
          <select name="payer" defaultValue={book.me.pid}>
            {people.map((x) => (
              <option key={x.pid} value={x.pid}>
                {x.login}
              </option>
            ))}
          </select>
        </label>
        <p>{t('weights')}</p>
        {people.map((x) => (
          <label key={x.pid}>
            {x.login}
            <I
              name={x.pid}
              type="number"
              min="0"
              max="1000000"
              required
              defaultValue="1"
            />
          </label>
        ))}
        <B disabled={busy}>{t('save')}</B>
      </form>
    </Card>
  )
}
createRoot(document.getElementById('app')).render(
  <NextIntlClientProvider
    messages={messages}
    locale="zh-CN"
    timeZone="Asia/Shanghai"
  >
    <App />
  </NextIntlClientProvider>,
)
