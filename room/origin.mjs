// Limit input to ASCII host syntax before URL parsing. URL alone normalizes
// credentials, dot segments and numeric IP aliases that we want to reject.
import { isIP } from 'node:net'

export function appOrigin(input, { localTest = false } = {}) {
  const invalid = () => {
    throw new Error(
      'APP_ORIGIN 必须为 HTTPS 源，例如 https://ledger.example.com',
    )
  }
  if (typeof input !== 'string' || input.length > 280) invalid()
  const m =
    /^(https?):\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?\/?$/i.exec(
      input,
    )
  if (!m || /\s/.test(input)) invalid()
  const host = m[2].toLowerCase()
  if (m[3] && (+m[3] < 1 || +m[3] > 65535)) invalid()
  if (host.startsWith('[')) {
    if (isIP(host.slice(1, -1)) !== 6) invalid()
  } else if (
    host.length > 253 ||
    host
      .split('.')
      .some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    invalid()
  let url
  try {
    url = new URL(input)
  } catch {
    invalid()
  }
  if (!host.startsWith('[') && host !== url.hostname) invalid()
  if (
    url.protocol !== 'https:' &&
    !(localTest && ['localhost', '127.0.0.1'].includes(host))
  )
    invalid()
  return url.origin
}
