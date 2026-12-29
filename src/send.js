// Results go by themselves to a private repository that holds nothing else, locked with the key of the fixed
// link (AES-256-GCM): GitHub sees only noise. The address and a key that can write only there are inside the
// locked week. The coach's computer picks them up from there.
const b64 = (bytes) => { let s = ''; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b); return btoa(s) }
const url64 = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const raw = (code) => Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

export async function lock(text, key) {
  const aes = await crypto.subtle.importKey('raw', raw(key), 'AES-GCM', false, ['encrypt'])
  const small = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: new TextEncoder().encode('result1') }, aes, small)
  return JSON.stringify({ v: 1, n: url64(nonce), d: url64(box) })
}

/** -> 'ok', 'later' (no signal, or GitHub is busy) or 'no' (the key isn't accepted: trying again won't help). */
export async function put(to, box, now = Date.now()) {
  const name = `${now}-${url64(crypto.getRandomValues(new Uint8Array(6)))}.json`
  try {
    const r = await fetch(`https://api.github.com/repos/${to.r}/contents/in/${name}`, {
      method: 'PUT', keepalive: true, signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${to.k}`, Accept: 'application/vnd.github+json' },
      body: JSON.stringify({ message: 'result', content: btoa(box) }),
    })
    if (r.ok) return 'ok'
    return r.status === 401 || r.status === 404 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') !== '0') ? 'no' : 'later'
  } catch { return 'later' }
}
