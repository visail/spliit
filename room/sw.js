// Per navigation, memory only. Losing the worker deliberately loses pending receipts.
const inbox = new Map()
let generation = 0
const base = self.location.origin
self.addEventListener('install', (e) => e.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
async function session() {
  const r = await fetch('/api', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'shareSession' }),
  })
  if (!r.ok) throw Error()
  const { scope } = await r.json()
  if (!scope) throw Error()
  return scope
}
function clear() {
  generation++
  inbox.clear()
}
function status(text) {
  return Response.redirect(base + '/#' + text, 303)
}
async function receive(event) {
  clear()
  const version = generation
  const id = event.resultingClientId
  const r = event.request
  if (
    !id ||
    r.mode !== 'navigate' ||
    !/^multipart\/form-data;/i.test(r.headers.get('content-type') || '') ||
    Number(r.headers.get('content-length')) > 2110000
  )
    return status('invalid')
  let scope
  try {
    scope = await session()
  } catch {
    return status('login-first')
  }
  try {
    const stream = r.body.getReader(),
      parts = []
    let size = 0
    while (true) {
      const { value, done } = await stream.read()
      if (done) break
      size += value.length
      if (size > 2110000) {
        await stream.cancel()
        throw Error()
      }
      parts.push(value)
    }
    const form = await new Response(new Blob(parts), {
      headers: { 'Content-Type': r.headers.get('Content-Type') },
    }).formData()
    const file = form.get('receipt')
    if (
      [...form].length !== 1 ||
      !(file instanceof File) ||
      !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
      file.size > 2097168 ||
      file.size < 12
    )
      throw Error()
    const page = await fetch('/', { cache: 'no-store' })
    if (!page.ok || page.redirected || version !== generation) throw Error()
    const item = { scope, file, expires: Date.now() + 120000 }
    inbox.set(id, item)
    setTimeout(() => {
      if (inbox.get(id) === item) inbox.delete(id)
    }, 120000)
    // Keep navigation URL including its fragment until the receiving page removes it.
    const h = new Headers(page.headers)
    for (const key of [
      'content-encoding',
      'content-length',
      'transfer-encoding',
    ])
      h.delete(key)
    return new Response(page.body, { headers: h })
  } catch {
    return status('invalid')
  }
}
function decode(s) {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  )
}
async function validate(item, key) {
  let file = item.file
  if (key) {
    if (!/^[\w-]{43}\.[\w-]{16}$/.test(key)) throw Error()
    const [secret, iv] = key.split('.').map(decode)
    const aes = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, [
      'decrypt',
    ])
    const data = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      aes,
      await file.arrayBuffer(),
    )
    file = new File([data], 'receipt', { type: file.type })
  }
  if (file.size > 2097152) throw Error()
  const data = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const magic = {
    'image/png': [137, 80, 78, 71, 13, 10, 26, 10],
    'image/jpeg': [255, 216, 255],
    'image/webp': [82, 73, 70, 70],
  }[file.type]
  if (
    !magic.every((n, i) => data[i] === n) ||
    (file.type === 'image/webp' &&
      String.fromCharCode(...data.slice(8)) !== 'WEBP')
  )
    throw Error()
  const img = await createImageBitmap(file, {
    resizeWidth: 32,
    resizeHeight: 32,
  })
  img.close()
  return file
}
self.addEventListener('message', (e) => {
  if (e.origin !== base || !e.source || e.source.type !== 'window') return
  const id = e.source.id
  if (e.data?.op === 'forget') {
    inbox.delete(id)
    return
  }
  if (e.data?.op === 'clear') {
    clear()
    return
  }
  const port = e.ports[0]
  if (!port) return
  e.waitUntil(
    (async () => {
      try {
        const item = inbox.get(id)
        if (
          !item ||
          item.expires <= Date.now() ||
          item.scope !== (await session())
        )
          throw Error()
        if (e.data.op === 'prepare' && !item.ready) {
          item.file = await validate(item, e.data.key)
          item.ready = true
          if (inbox.get(id) !== item) throw Error()
          port.postMessage({ expires: item.expires })
        } else if (
          e.data.op === 'take' &&
          item.ready &&
          inbox.get(id) === item &&
          item.expires > Date.now()
        ) {
          inbox.delete(id)
          port.postMessage({ file: item.file })
        } else throw Error()
      } catch {
        inbox.delete(id)
        port.postMessage({ error: true })
      }
    })(),
  )
})
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (u.origin !== base) return
  if (u.pathname === '/share' && e.request.method === 'POST') {
    e.respondWith(receive(e))
    return
  }
  if (e.request.mode === 'navigate')
    e.respondWith(
      fetch(e.request).catch(
        () =>
          new Response('请联网后刷新，暂存图片需重新分享', {
            headers: {
              'Content-Type': 'text/plain;charset=UTF-8',
              'Cache-Control': 'no-store',
            },
          }),
      ),
    )
})
