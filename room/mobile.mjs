import { check, summarize } from './books.mjs'

export const categories = {
  房租: ['月租', '物业', '车位'],
  水电燃气: ['水费', '电费', '燃气', '供暖'],
  日用品: ['清洁', '纸品', '洗护', '厨具'],
  餐饮: ['买菜', '外卖', '聚餐', '零食'],
  通讯: ['宽带', '话费'],
  家居: ['家具', '电器', '维修'],
  出行: ['打车', '公交', '停车'],
  其他: ['杂项', '服务'],
}
export function metadata(kind, memo) {
  if (kind != null) {
    check(typeof kind === 'string')
    const [parent, child, ...extra] = kind.split('/')
    check(
      !extra.length &&
        Object.hasOwn(categories, parent) &&
        categories[parent].includes(child),
    )
  }
  check(
    memo == null ||
      (typeof memo === 'string' &&
        memo.length <= 100 &&
        !/[\p{Cc}]|\d{10}/u.test(memo)),
  )
  return [kind ?? null, memo?.trim() || null]
}
export async function overview(q, user) {
  const groups = await q(
    `select m.g,m.pid,g.name,
 (select count(*)::int from settlement_notice n where n.g=m.g and n.pid=m.pid and n.read_at is null) as unread,
 (select id from settlement_notice n where n.g=m.g and n.pid=m.pid order by created desc,id desc limit 1) as latest,
 (select count(*)::int from monthly_draft d where d.g=m.g and d.expense is null) as pending,
 ((select count(*) from statement_aa s where s.g=m.g)
 +(select count(*) from settlement_ack a where a.g=m.g)
 +(select count(t.sent)+count(t.received) from transfer t where t.g=m.g)) as progress,
 (select md5(string_agg(z.pid,',' order by z.pid)) from member z where z.g=m.g and z.active) as roster,
 (select count(*)::int from member z where z.g=m.g and z.active) as members,
 to_char(max(e."createdAt")+interval '8 hours','YYYY-MM-DD HH24:MI:SS.US') as activity,
 to_char(g."createdAt"+interval '8 hours','YYYY-MM-DD') as created,
 coalesce(sum(e.amount) filter(where e."paidById"=m.pid),0)::text as paid
 from member m join "Group" g on m.g=g.id
 left join "Expense" e on e."groupId"=g.id and not e."isReimbursement"
 and exists(select 1 from posting where id=e.id)
 where g.archived_at is null and m.active and m.login=$1 group by m.pid,g.id order by g.name,g.id`,
    user,
  )
  return { user, groups, categories }
}
export function personalRows(rows, pid) {
  return rows.map((row) => ({
    ...row,
    myShare: summarize([row])[pid]?.paidFor ?? 0,
  }))
}
