import { z } from 'zod'
import { check, local, next, pool, post, tx } from './books.mjs'
import { metadata } from './mobile.mjs'
import { date, title } from './vision.mjs'

const today = () => local().slice(0, 10)
export function dueOn(month, n) {
  const last = new Date(Date.parse(next(month) + '-01') - 86400000).getUTCDate()
  return month + '-' + String(Math.min(n, last)).padStart(2, '0')
}
function firstCycle(day, n) {
  const m = day.slice(0, 7)
  return (dueOn(m, n) < day ? next(m) : m) + '-01'
}
export async function resumeMonthly(q, g) {
  const day = today()
  for (const t of await q(
    'select id,config from monthly_template where g=$1 and enabled',
    g,
  ))
    await q(
      'update monthly_template set next_month=$2 where id=$1',
      t.id,
      firstCycle(day, t.config.dueDay),
    )
}
// All operations below hold the same Group lock as normal writes and archiving.
export async function generate(q, g, day = today()) {
  for (const t of await q(
    `select id,config,to_char(next_month,'YYYY-MM') as month from monthly_template where g=$1 and enabled and next_month<=$2::date`,
    g,
    day,
  )) {
    let month = t.month
    while (dueOn(month, t.config.dueDay) <= day) {
      await q(
        'insert into monthly_draft(g,template,cycle,due,config) values($1,$2,$3,$4,$5) on conflict(template,cycle) do nothing',
        g,
        t.id,
        month + '-01',
        dueOn(month, t.config.dueDay),
        t.config,
      )
      month = next(month)
    }
    if (month !== t.month)
      await q(
        'update monthly_template set next_month=$2 where id=$1',
        t.id,
        month + '-01',
      )
  }
}
export async function sweepMonthly(now = new Date()) {
  const day = local(now).slice(0, 10)
  const { rows } = await pool.query(
    'select distinct g from monthly_template where enabled and next_month<=$1::date',
    [day],
  )
  for (const { g } of rows)
    await tx(async (q) => {
      if (
        (
          await q(
            'select id from "Group" where id=$1 and archived_at is null for update',
            g,
          )
        ).length
      )
        await generate(q, g, day)
    })
}
function missing(config, people) {
  const active = new Set(people.filter((p) => p.active).map((p) => p.pid))
  return [...new Set([config.payer, ...Object.keys(config.weights)])]
    .filter((pid) => !active.has(pid))
    .sort()
}
function validate(b, people, template) {
  const config = {
    title: title.parse(b.title),
    kind: z.string().parse(b.kind),
    payer: z.string().parse(b.payer),
    weights: z
      .record(z.string(), z.number().int().min(1).max(1000000))
      .parse(b.weights),
    amount:
      template && b.amount == null
        ? null
        : z.number().int().min(1).max(100000000).parse(b.amount),
  }
  metadata(config.kind, b.memo)
  check(Object.keys(config.weights).length && !missing(config, people).length)
  if (template) config.dueDay = z.number().int().min(1).max(31).parse(b.dueDay)
  return config
}
function reviewed(config, b, people) {
  const removed = missing(config, people)
  check(JSON.stringify(removed) === JSON.stringify(b.reviewed ?? []))
}
export async function monthly(q, g, me, people, b) {
  await generate(q, g)
  if (b.op === 'monthly') {
    const templates = await q(
      "select id,config,enabled,revision from monthly_template where g=$1 order by config->>'title',id",
      g,
    )
    const drafts = await q(
      `select id,template,config,to_char(due,'YYYY-MM-DD') as due from monthly_draft where g=$1 and expense is null order by due,id`,
      g,
    )
    for (const x of [...templates, ...drafts])
      x.removed = missing(x.config, people)
    return { templates, drafts }
  }
  const id = z.uuid().parse(b.id)
  if (b.op === 'confirmMonthly') {
    const [d] = await q(
      'select config,expense from monthly_draft where g=$1 and id=$2 for update',
      g,
      id,
    )
    check(d)
    if (d.expense) return { id: d.expense, duplicate: true }
    reviewed(d.config, b, people)
    const config = validate(b, people, false)
    const result = await post(
      q,
      g,
      me,
      {
        ...config,
        day: date.parse(b.day),
        memo: metadata(config.kind, b.memo)[1],
        key: 'monthly-' + id,
      },
      people,
    )
    check(result.id)
    await q(
      'update monthly_draft set expense=$2,confirmed_by=$3,confirmed_at=now() where id=$1',
      id,
      result.id,
      me.pid,
    )
    return result
  }
  const [old] = await q(
    'select creator,config,revision from monthly_template where id=$1 and g=$2',
    id,
    g,
  )
  if (b.op === 'toggleMonthly') {
    check(old && old.revision === b.revision && typeof b.enabled === 'boolean')
    if (b.enabled) check(!missing(old.config, people).length)
    await q(
      'update monthly_template set enabled=$2,next_month=$3,revision=revision+1 where id=$1',
      id,
      b.enabled,
      firstCycle(today(), old.config.dueDay),
    )
  } else {
    const config = validate(b, people, true)
    const start = firstCycle(today(), config.dueDay)
    if (b.revision === 0) {
      if (old) {
        check(old.creator === me.pid)
        return { id, duplicate: true }
      }
      await q(
        'insert into monthly_template(id,g,creator,config,enabled,next_month) values($1,$2,$3,$4,true,$5)',
        id,
        g,
        me.pid,
        config,
        start,
      )
    } else {
      check(old && old.revision === b.revision)
      reviewed(old.config, b, people)
      await q(
        'update monthly_template set config=$2,next_month=$3,revision=revision+1 where id=$1',
        id,
        config,
        start,
      )
    }
  }
  await generate(q, g)
  return { id }
}
