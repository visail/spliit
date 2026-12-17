import { randomInt } from 'node:crypto'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

export function prefix(value) {
  if (value === undefined || value === '') return '/admin'
  if (
    typeof value !== 'string' ||
    value.length !== 5 ||
    !/^[A-Za-z]{5}$/.test(value) ||
    /^(admin|share)$/i.test(value)
  )
    throw Error('ADMIN_SLUG 需要五个英文字母且不能为保留名称')
  return '/' + value
}
export function initialize(file = '.env') {
  const fd = fs.openSync(file + '.slug-lock', 'wx', 0o600)
  try {
    if (!fs.lstatSync(file).isFile()) throw Error('请使用已有普通 .env 文件')
    const raw = fs.readFileSync(file, 'utf8')
    const defs = raw
      .split('\n')
      .filter((s) => /^\s*(export\s+)?ADMIN_SLUG\b/.test(s))
    if (defs.length > 1) throw Error('请合并重复配置')
    const line = defs[0]
    if (line !== undefined) {
      const m = line.match(
        /^\s*(?:export\s+)?ADMIN_SLUG\s*=\s*(['"]?)([a-zA-Z]*)\1\s*(?:#.*)?$/,
      )
      if (!m) throw Error('请检查 ADMIN_SLUG 配置')
      if (m[2]) {
        prefix(m[2])
        return
      }
    }
    const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
    let v
    do {
      v = Array.from({ length: 5 }, () => alphabet[randomInt(52)]).join('')
    } while (/^(admin|share)$/i.test(v))
    const tmp = file + '.slug-new'
    const next =
      line === undefined
        ? raw + (raw.endsWith('\n') ? '' : '\n') + 'ADMIN_SLUG=' + v + '\n'
        : raw
            .split('\n')
            .map((s) =>
              s === line
                ? s.replace(/=(\s*)(?:''|"")?/, (_, space) => '=' + v + space)
                : s,
            )
            .join('\n')
    fs.writeFileSync(tmp, next, { flag: 'wx', mode: 0o600 })
    fs.renameSync(tmp, file)
  } finally {
    fs.closeSync(fd)
    fs.unlinkSync(file + '.slug-lock')
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  initialize()
