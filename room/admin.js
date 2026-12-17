const el = (id) => document.getElementById(id)
let locked = false
function hide() {
  el('secret').textContent = ''
  el('credential').hidden = true
}
function clear() {
  hide()
  el('panel').hidden = true
  el('login').hidden = false
  for (const k of ['accounts', 'events', 'archives']) el(k).replaceChildren()
  for (const s of document.querySelectorAll('select')) s.replaceChildren()
}
async function request(op, data = {}) {
  const r = await fetch(location.pathname + '/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, op }),
  })
  if (r.status === 401) clear()
  if (!r.ok) throw Error()
  return r.json()
}
function draw({ accounts, members, groups, events }) {
  clear()
  el('login').hidden = true
  el('panel').hidden = false
  const form = el('access').elements
  const name = (g) =>
    groups.find((x) => x.id === g)?.name + ' · ' + g.slice(0, 6)
  for (const x of groups) {
    if (!x.archived_at) form.g.add(new Option(name(x.id), x.id))
    const row = document.createElement('article'),
      button = document.createElement('button')
    row.textContent =
      name(x.id) +
      ' · ' +
      x.snapshots +
      ' 份快照' +
      (x.archived_at ? ' · 已归档 ' : ' · 使用中 ')
    button.textContent = x.archived_at ? '恢复账本' : '删除（归档）'
    button.onclick = () => {
      if (
        !confirm(
          x.archived_at
            ? '恢复原成员权限与账本？'
            : '归档后所有成员将不可见。保留账目、结算和成员，可恢复。',
        )
      )
        return
      if (prompt('再次输入完整账本名确认') !== x.name) return
      run(x.archived_at ? 'restore' : 'archive', { g: x.id, name: x.name })
    }
    row.append(button)
    el('archives').append(row)
  }
  for (const a of accounts) {
    const login = a.login
    form.login.add(new Option(login, login))
    const row = document.createElement('article')
    const belong = members
      .filter((m) => m.login === login)
      .map((m) => name(m.g) + (m.active ? '' : '（已移除）'))
    row.textContent = [
      login,
      a.disabled ? '已停用' : a.temporary ? '待改密' : '正常',
      ...belong,
    ].join(' / ')
    row.append(document.createElement('br'))
    for (const [op, text] of [
      ['revoke', '注销全部会话'],
      ['reset', '重置密码'],
      a.disabled ? ['enable', '启用'] : ['disable', '停用'],
    ]) {
      const b = document.createElement('button')
      b.textContent = text
      b.onclick = () => {
        if (confirm(text + ' · ' + login + '？')) run(op, { login })
      }
      row.append(b)
    }
    el('accounts').append(row)
  }
  const labels = {
    assign: '分配',
    remove: '移除',
    create: '建账',
    register: '创建账号',
    reset: '重置密码',
    disable: '停用',
    enable: '启用',
    revoke: '撤销会话',
  }
  for (const e of events) {
    const p = document.createElement('p')
    p.textContent = [
      new Date(e.changed).toLocaleString('zh-CN'),
      e.actor,
      labels[e.action],
      e.subject,
      e.g && name(e.g),
    ]
      .filter(Boolean)
      .join(' · ')
    el('events').append(p)
  }
}
async function run(op, data) {
  if (locked) return
  locked = true
  hide()
  el('notice').textContent = ''
  try {
    const result = await request(op, data)
    if (op === 'logout') {
      clear()
      return
    }
    if (result.blocked) {
      el('notice').textContent = '仍有待结算流水或结算中的批次，请先完成结算。'
      return
    }
    draw(op === 'list' ? result : await request('list'))
    if (result.temporary) {
      el('secret').textContent = result.temporary
      el('credential').hidden = false
      setTimeout(hide, 60000)
    }
    if (op !== 'list') el('notice').textContent = '已完成'
  } catch {
    if (op !== 'list')
      el('notice').textContent =
        '操作未完成，请核对管理员登录、账号与分配状态。'
  } finally {
    locked = false
  }
}
for (const form of document.forms)
  form.onsubmit = (e) => {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(form))
    const op = e.submitter?.value || form.id
    if (op === 'remove' && !confirm('移除 ' + data.login + ' 的账本权限？'))
      return
    if (form.id !== 'access') form.reset()
    run(op, data)
  }
el('exit').onclick = () => run('logout')
el('hide').onclick = hide
addEventListener('pagehide', clear)
run('list')
