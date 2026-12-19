import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function presetTests({
  a,
  b,
  manage,
  user,
  other,
  today,
  groups,
}) {
  const third = '预设成员'
  await manage('register', { login: third })
  const name = '个人分摊测试'
  const { g } = await manage('create', { name })
  for (const login of [user, other, third]) await manage('assign', { g, login })
  const book = () => a('mobileBook', { g })
  const before = await book()
  const A = before.me.pid,
    B = (await b('mobileBook', { g })).me.pid,
    C = before.people.find((x) => x.login === third).pid
  const weights = { [A]: 3, [B]: 7 }
  const base = { g, id: randomUUID(), revision: 0, name: '按房间', weights }
  const list = async () => (await a('presets', { g })).presets
  const save = (v) => a('savePreset', v)
  await Promise.all([save(base), save(base)])
  assert.equal((await list()).length, 1)
  const ref = { ...base, revision: 1 }
  assert.equal((await b('presets', { g })).presets.length, 0)
  for (const op of ['applyPreset', 'deletePreset', 'savePreset']) {
    await b(op, ref, 403)
    await a(op, { ...ref, g: groups[0] }, 403)
  }
  for (const op of ['presets', 'applyPreset', 'deletePreset', 'savePreset'])
    await a(op, { ...ref, g: groups[3] }, 403)
  for (const weights of [
    {},
    { [A]: 0 },
    { [B]: 1.5 },
    { [A]: 1000001 },
    { [(await a('mobileBook', { g: groups[0] })).me.pid]: 1 },
  ])
    await a('savePreset', { ...ref, weights }, 403)
  await save({ ...ref, name: '房租' })
  await a('deletePreset', ref, 403)
  await a('savePreset', ref, 403)
  const rent = { ...ref, revision: 2 }
  assert.deepEqual((await a('applyPreset', rent)).weights, weights)
  const water = {
    ...base,
    id: randomUUID(),
    name: '三人均分',
    weights: { [A]: 1, [B]: 1, [C]: 1 },
  }
  await save(water)
  const waterRef = { ...water, revision: 1 }
  assert.deepEqual((await a('applyPreset', waterRef)).weights, water.weights)
  await manage('disable', { login: third })
  assert.deepEqual((await list()).find((x) => x.id === water.id).removed, [C])
  await a('applyPreset', waterRef, 403)
  await manage('enable', { login: third })
  await manage('remove', { login: third, g })
  await a('applyPreset', waterRef, 403)
  const fixed = { ...waterRef, weights: { [A]: 1, [B]: 1 } }
  await a('savePreset', fixed, 403)
  await save({ ...fixed, reviewed: [C] })
  assert.deepEqual((await book()).rows, before.rows)
  await manage('archive', { g, name })
  await a('presets', { g }, 403)
  await manage('restore', { g, name })
  const expense = { g, day: today, title: '合成分摊', amount: 101, payer: A }
  for (const w of [(await a('applyPreset', rent)).weights, fixed.weights])
    await a('post', { ...expense, key: randomUUID(), weights: w })
  const history = (await book()).rows
  const theirs = (await b('mobileBook', { g })).rows
  assert.equal(history.length, 2)
  for (const row of history) {
    assert.equal(row.amount, 101)
    assert.equal(row.myShare + theirs.find((t) => t.id === row.id).myShare, 101)
  }
  assert.deepEqual(history.find((r) => r.weights[A] === 3).weights, weights)
  assert.deepEqual((await a('applyPreset', rent)).weights, weights)
  await a('deletePreset', rent)
  await a('applyPreset', rent, 403)
  assert.deepEqual((await book()).rows, history)
  const empty = groups[2]
  const mine = (await a('mobileBook', { g: empty })).me.pid
  const local = { ...base, g: empty, weights: { [mine]: 1 } }
  await save(local)
  await manage('remove', { g: empty, login: user })
  for (const op of ['presets', 'applyPreset', 'deletePreset', 'savePreset'])
    await a(op, { ...local, revision: 1 }, 403)
  await manage('assign', { g: empty, login: user })
  console.log(
    'Presets: private CRUD, concurrent retry, rename/reuse, stale revision, cross-book, archive, revocation, disabled/removed repair, three-way even, 3:7 and 101 fen, history unchanged OK',
  )
}
