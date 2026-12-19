import assert from 'node:assert/strict'
import sharp from 'sharp'
import { chooseCategory, scan } from '../../room/vision.mjs'

export async function categoryTests(mock, count) {
  const ids = ['房租/月租', '水电燃气/电费', '日用品/清洁', '家居/家具']
  const candidate = (score, id = ids[0]) => ({ score, id })
  for (const bad of [
    undefined,
    null,
    [],
    {},
    [candidate(0.74)],
    [candidate('1')],
    [candidate(1.1)],
    [candidate(NaN)],
    [candidate(1, '不存在/无')],
    [candidate(0.9), candidate(0.9, ids[1])],
    [candidate(0.9), candidate(0.81, ids[1])],
    Array(7).fill(candidate(0.99)),
  ])
    assert.equal(chooseCategory(bad), null)
  assert.equal(chooseCategory([candidate(0.8), candidate(0.7, ids[1])]), ids[0])
  const png = (
    await sharp({
      create: { width: 220, height: 320, channels: 3, background: '#edf' },
    })
      .png()
      .toBuffer()
  ).toString('base64')
  for (const [i, id] of ids.entries()) {
    mock({
      purpose: '合租',
      detail: id,
      candidates: [
        candidate(1, '无效'),
        candidate(0.5, ids[(i + 1) % 4]),
        candidate(0.91, id),
        candidate(0.84, id),
      ],
    })
    const r = await scan(png)
    assert.equal(r.suggestedKind, id)
    assert.equal(r.kind, '消费')
    assert.equal(r.amount, 3870)
    assert.ok(!('candidates' in r || 'purpose' in r || 'detail' in r))
  }
  for (const fields of [
    {},
    { candidates: [candidate(0.72)] },
    { candidates: [candidate(0.9), candidate(0.9, ids[1])] },
  ]) {
    mock(fields)
    assert.equal((await scan(png)).suggestedKind, null)
  }
  mock({ detail: '退款' })
  await assert.rejects(scan(png))
  assert.equal(count(), 8)
  mock({})
  console.log(
    'Four kinds, ranking, invalid, ties, ambiguity, missing fields, refund rejection, one call each OK',
  )
}
