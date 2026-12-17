const sw = navigator.serviceWorker
export function clearShare() {
  sw?.controller?.postMessage({ op: 'clear' })
}
function send(op, key) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => {
      channel.port1.close()
      reject(Error())
    }, 10000)
    channel.port1.onmessage = (e) => {
      clearTimeout(timer)
      channel.port1.close()
      e.data.error ? reject(Error()) : resolve(e.data)
    }
    sw.controller.postMessage({ op, key }, [channel.port2])
  })
}
export const takeShare = () => send('take').then((x) => x.file)
export async function receiveShare() {
  const fragment = location.hash.slice(1),
    post = location.pathname === '/share'
  if (post || fragment) history.replaceState(null, '', '/')
  if (!sw) return 'unsupported'
  if (fragment === 'login-first' || fragment === 'invalid') return fragment
  if (!post) return null
  try {
    const key = fragment.startsWith('sealed=') ? fragment.slice(7) : ''
    const result = await send('prepare', key)
    return result.expires
  } catch {
    return 'invalid'
  }
}
if (sw)
  sw.register('/sw.js', { updateViaCache: 'none' })
    .then(() => sw.ready)
    .then(() => {
      const link = document.createElement('link')
      link.rel = 'manifest'
      link.href = '/manifest.webmanifest'
      document.head.append(link)
    })
    .catch(() => {})
