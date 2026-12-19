import assert from 'node:assert/strict'
import { cell } from '../../room/reconcile.mjs'

export async function reconcileTests({
  a,
  b,
  g,
  post,
  A,
  B,
  previous,
  today,
  month,
  bill,
}) {
  const base = { g, from: month + '-01', to: today }
  const options = { ...base, text: '薄荷', amount: 13920, category: '水电燃气' }
  const rows = async (extra) =>
    (await a('searchRows', { ...options, ...extra })).rows
  assert.equal((await rows({})).length, 1)
  assert.equal((await rows({ amount: 13921 })).length, 0)
  assert.equal((await rows({ payer: A })).length, 0)
  assert.equal((await rows({ text: '合成', payer: B }))[0].title, '电费')
  await a('searchRows', { ...options, amount: 1.1 }, 403)
  await a('exportRows', { ...options, from: today, to: previous }, 403)
  const csv = (await a('exportRows', base)).csv
  assert(csv.startsWith('\ufeff"交易期间"'))
  assert(csv.includes('"3584.20","3338.00","1075.26"'))
  assert(!csv.includes(A) && !csv.includes(B))
  assert(
    (await b('exportRows', base)).csv.includes('"3584.20","246.20","2508.94"'),
  )
  for (const trigger of ['=', '+', '-', '@', '\t =', '\r@', '\u200b＋'])
    assert(cell(trigger + '1').startsWith('"' + String.fromCharCode(39)))
  assert.equal(cell('中文,"甲"\r\n乙'), '"中文,""甲""\r\n乙"')
  await a('post', {
    ...post(1234, '日用品/纸品', A, previous),
    title: '=1+1',
    memo: '@中文,"备注"',
  })
  const late = await a('exportRows', { g, from: previous, to: previous })
  assert.equal(late.count, 2)
  assert(
    late.csv.includes("'=1+1") && late.csv.includes("'@中文," + '""备注""'),
  )
  assert(late.csv.includes('"快照外补录","12.34","待结算"'))
  assert.deepEqual(
    (await a('mobileBook', { g })).bills.find((x) => x.period === bill.period)
      .snapshot,
    bill.snapshot,
  )
  for (let n = 0; n < 41; n++)
    await a('post', { ...post(1, '日用品/纸品'), memo: '跨页测试' + n })
  const multi = { ...base, text: '跨页测试' }
  assert.equal((await a('searchRows', multi)).rows.length, 41)
  const across = await a('exportRows', multi)
  assert.equal(across.count, 41)
  assert(across.csv.includes('"0.41","0.41"'))
  console.log('CSV: all 41 matches included across display pages OK')
  console.log(
    'CSV: CNY totals, precise search, payer, memo, category, scope, BOM, quoting, formula guards, late entry and frozen snapshot OK',
  )
}
