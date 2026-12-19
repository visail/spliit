import { z } from 'zod'
import { check } from './books.mjs'
import { title } from './vision.mjs'

// Called after active membership checks under the same Group lock as post().
export async function presets(q, g, me, b) {
  const active = new Set(
    (
      await q(
        'select pid from member join account using(login) where g=$1 and active and not disabled',
        g,
      )
    ).map((p) => p.pid),
  )
  const missing = (w) =>
    Object.keys(w)
      .filter((id) => !active.has(id))
      .sort()
  const list = async () => ({
    presets: (
      await q(
        'select id,name,weights,revision from split_preset where g=$1 and author=$2 order by name,id',
        g,
        me.pid,
      )
    ).map((p) => ({ ...p, removed: missing(p.weights) })),
  })
  if (b.op === 'presets') return list()
  const id = z.uuid().parse(b.id)
  const [old] = await q(
    'select name,weights,revision from split_preset where g=$1 and author=$2 and id=$3',
    g,
    me.pid,
    id,
  )
  if (b.op === 'deletePreset' || b.op === 'applyPreset') {
    check(old && old.revision === b.revision)
    if (b.op === 'applyPreset') {
      check(!missing(old.weights).length)
      return { weights: old.weights }
    }
    await q(
      'delete from split_preset where g=$1 and author=$2 and id=$3',
      g,
      me.pid,
      id,
    )
    return list()
  }
  const name = title.parse(b.name)
  const weights = z
    .record(z.string(), z.number().int().min(1).max(1000000))
    .parse(b.weights)
  check(Object.keys(weights).length > 0 && !missing(weights).length)
  if (b.revision === 0) {
    if (old) {
      check(
        old.revision === 1 &&
          old.name === name &&
          JSON.stringify(Object.entries(old.weights).sort()) ===
            JSON.stringify(Object.entries(weights).sort()),
      )
      return list()
    }
    check(
      (
        await q(
          'select count(*)::int n from split_preset where g=$1 and author=$2',
          g,
          me.pid,
        )
      )[0].n < 100,
    )
    await q(
      'insert into split_preset(g,author,id,name,weights) values($1,$2,$3,$4,$5)',
      g,
      me.pid,
      id,
      name,
      weights,
    )
  } else {
    check(
      old &&
        old.revision === b.revision &&
        JSON.stringify(missing(old.weights)) ===
          JSON.stringify(b.reviewed ?? []),
    )
    await q(
      'update split_preset set name=$4,weights=$5,revision=revision+1 where g=$1 and author=$2 and id=$3',
      g,
      me.pid,
      id,
      name,
      weights,
    )
  }
  return list()
}
