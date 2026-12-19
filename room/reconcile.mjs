import { z } from 'zod'
import { check, entries, ledger } from './books.mjs'
import { categories, personalRows } from './mobile.mjs'
import { date } from './vision.mjs'

export function cell(value) {
  let s = String(value)
  // Only application-generated numbers can start with a bare minus.
  if (typeof value === 'string' && /^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(s))
    s = "'" + s
  return '"' + s.replaceAll('"', '""') + '"'
}
function line(...values) {
  return values.map(cell).join(',') + '\r\n'
}
function yuan(n) {
  check(Number.isSafeInteger(n))
  return (
    (n < 0 ? '-' : '') +
    Math.floor(Math.abs(n) / 100) +
    '.' +
    String(Math.abs(n) % 100).padStart(2, '0')
  )
}
function record(values) {
  return (
    values
      .map((v) => (typeof v === 'number' ? '"' + yuan(v) + '"' : cell(v)))
      .join(',') + '\r\n'
  )
}
export async function reconcile(q, g, me, people, b) {
  const from = date.parse(b.from),
    to = date.parse(b.to)
  check(from <= to)
  const text = z
    .string()
    .max(160)
    .parse(b.text ?? '')
    .trim()
    .toLowerCase()
  const category = z.string().parse(b.category ?? '全部')
  check(
    category === '全部' ||
      category === '未分类' ||
      Object.hasOwn(categories, category),
  )
  const amount = b.amount ?? null
  check(amount === null || Number.isSafeInteger(amount))
  const payer = b.payer ?? null
  const names = new Map(people.map((p) => [p.pid, p.login]))
  check(payer === null || names.has(payer))
  const name = (id) => names.get(id) ?? '历史成员'
  const book = await ledger(q, g)
  const reports = new Map(
    book.bills
      .filter((x) => x.mode !== 'batch')
      .map((x) => [
        x.period,
        new Set((x.snapshot.rows ?? []).map((r) => r.id)),
      ]),
  )
  const rows = personalRows(
    (await entries(q, g))
      .filter(
        (r) =>
          r.day >= from &&
          r.day <= to &&
          (amount === null || r.amount === amount) &&
          (!payer || r.payer === payer) &&
          (category === '全部' ||
            category === (r.kind ?? '未分类').split('/')[0]) &&
          [r.title, r.memo ?? '', name(r.payer)].some((s) =>
            s.toLowerCase().includes(text),
          ),
      )
      .sort((a, b) => b.day.localeCompare(a.day)),
    me.pid,
  )
  const result = rows.map((r) => ({
    day: r.day,
    title: r.title,
    memo: r.memo,
    kind: r.kind,
    payer: r.payer,
    amount: r.amount,
    myShare: r.myShare,
    period: r.period,
    state: book.state(r.id),
  }))
  if (b.op === 'searchRows') return { rows: result }
  let csv =
    '\ufeff' +
    line(
      '交易期间',
      from,
      to,
      '北京时间',
      '人民币元',
      '账本',
      (await q('select name from "Group" where id=$1', g))[0].name,
      '本人',
      name(me.pid),
    )
  csv += line(
    '日期',
    '说明',
    '备注',
    '分类',
    '付款人',
    '参与人及份数',
    '净支出',
    '本人实付',
    '本人应摊',
    '入账月',
    '原交易月报',
    '快照外差额',
    '结算状态',
    '类型',
  )
  let sum = 0,
    paid = 0,
    share = 0,
    delta = 0
  for (const r of rows) {
    const report = reports.get(r.day.slice(0, 7))
    const late = report ? !report.has(r.id) : r.period > r.day.slice(0, 7)
    const mine = r.payer === me.pid ? r.amount : 0
    const diff = late ? r.amount : 0
    sum += r.amount
    paid += mine
    share += r.myShare
    delta += diff
    csv += record([
      r.day,
      r.title,
      r.memo ?? '',
      r.kind ?? '未分类',
      name(r.payer),
      Object.entries(r.weights)
        .map(([id, w]) => name(id) + ' × ' + w)
        .join('、'),
      r.amount,
      mine,
      r.myShare,
      r.period,
      late ? '快照外补录' : report ? '已纳入' : '未出账',
      diff,
      book.state(r.id),
      r.reversal ? '冲销' : '支出',
    ])
  }
  csv += record([
    '筛选合计',
    '',
    '',
    '',
    '',
    '',
    sum,
    paid,
    share,
    '',
    '',
    delta,
    '',
    '',
  ])
  return { csv, count: rows.length }
}
