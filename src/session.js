// The workout itself, with no page in it: reading the plan from the link,
// what has been done so far, and the result that goes back to the chat.
//
// Plan (written by the bot, deflated, base64url, after the # of the link):
//   {v:1, i:id, d:"YYYY-MM-DD", t:title, w:where, c:coach, e:[exercise]}
// exercise: {n:name, c:clip (1 = named as the exercise), k:"r"|"s"|"m" (reps, seconds, minutes), s:sets,
//   lo, hi, w:kg (missing = bodyweight, 0 = choose), r:rest seconds,
//   b:1 a warm-up (before the training, not asked how it felt),
//   q:cue, p:1 per side, z:setting ("Speed 4.5"), a:[exercise],
//   u:[weights there are] or a step in kg, up:[n, kg, lo, hi] (the first n
//   sets go heavier than w), y:why the weight changed, j:how close to the
//   next one, h:[session] oldest first}
// session: [days since 1970, "e"|"r"|"h"|"f"|"" how it felt, kg or [kg per
//   set] (0 = none), [reps or seconds or minutes per set]]
// Result: {v:1, i:id, b:start, f:end, n:note, x:[
//   {e:index, o:option, k:kind, s:[[kg|null, value, when]], t:time, f:feel, n:note} |
//   {e:index, q:reason, n:note}], l:[[when, tap, exercise, option or value]]}
//   when = seconds after b; taps are in EVENTS

export const MAX_BYTES = 4096                 // what Telegram carries back
export const EVENTS = { s: 'started', g: 'timer started', p: 'timer paused', r: 'timer went on', x: 'timer stopped', a: 'took option', l: 'put off', f: 'how it felt', k: 'skipped', c: 'set corrected', n: 'note' }
export const FEELS = ['easy', 'right', 'hard', 'failed']
export const REASONS = ['Too hard', 'Pain or discomfort', 'Machine busy', 'No time', 'Not feeling it', 'Other']

export async function readPlan(hash) {
  const code = hash.replace(/^#/, '').split(/[?&]/)[0]
  if (!/^[\w-]{20,}$/.test(code)) return null
  const bin = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const text = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
  const plan = JSON.parse(text)
  if (plan?.v !== 1 || !plan.i || !Array.isArray(plan.e) || !plan.e.length) return null
  for (const e of plan.e) for (const o of [e, ...(e.a ?? [])]) if (o.c === 1) o.c = slug(o.n)
  return plan
}
// ---- the week behind one fixed link: #w.<gist>.<key>
// The gist holds {v, n: nonce, d: AES-256-GCM of deflated JSON}. Inside: {v: 1, at: s, c: coach,
// days: {date: {p: plan} or {r: "rest day, one line"}, with u: 1 not approved yet, w: 1 to be looked at again, x: 1 logged}}.
const bytes = (code) => Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
export function weekLink(hash) {
  const m = /^#w\.([0-9a-f]{20,40})\.([\w-]{43})$/.exec(hash)
  return m && { gist: m[1], key: m[2] }
}
export async function readWeek(text, key) {
  const box = JSON.parse(text), aes = await crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, ['decrypt'])
  const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.n), additionalData: new TextEncoder().encode('week1') }, aes, bytes(box.d))
  const week = JSON.parse(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text())
  if (week?.v !== 1 || !week.days) throw new Error('not a week')
  return week
}
export const dayKey = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
export const dayDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d) }
/** A result for pasting in a chat: packed, so nothing in the chat can alter it, and short enough for one message. */
export async function packCopy(res, most = 4000) {
  for (let max = 12000; ; max = Math.floor(max * 0.7)) {
    const out = await new Response(new Blob([pack(res, max)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()
    const text = 'workout:z' + btoa(String.fromCharCode(...new Uint8Array(out))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    if (text.length <= most || max < 1500) return text
  }
}

/** Every tap that says something, with its time. A note counts once, when it was last touched. */
export function mark(st, now, tap, e = -1, more) {
  const log = (st.log ??= [])
  if (tap === 'n') { const i = log.findIndex((x) => x[1] === 'n' && x[2] === e); if (i >= 0) log.splice(i, 1) }
  log.push(more === undefined ? [now, tap, e] : [now, tap, e, more])
  if (log.length > 200) log.shift()
}

// The timer of an exercise in minutes: {e, o, mins, from, end (0 = paused), left (ms, while paused)}.
export const startRun = (e, o, mins, now) => ({ e, o, mins, from: now, end: now + mins * 6e4, left: 0 })
export const leftOf = (run, now) => Math.max(0, run.end ? run.end - now : run.left)
export const pauseRun = (run, now) => ({ ...run, left: leftOf(run, now), end: 0 })
export const goOn = (run, now) => ({ ...run, end: now + run.left, left: 0 })
/** What it comes to: the whole time, or so far (under half a minute is nothing). */
export function ranFor(run, now) {
  const left = leftOf(run, now), done = run.mins * 6e4 - left
  if (left <= 0) return { val: run.mins, t: run.end || now }
  return done < 3e4 ? null : { val: Math.max(1, Math.round(done / 6e4)), t: now }
}
export const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

export const fresh = (plan) => ({ v: 1, id: plan.i, start: 0, cur: 0, rest: 0, note: '', sent: 0, at: 0, run: null, log: [],
  ex: plan.e.map(() => ({ opt: 0, done: {}, feel: '', note: '', skip: '', over: false, later: false })) })

export const options = (e) => [e, ...(e.a ?? [])]
export const option = (plan, st, i) => {
  const e = plan.e[i], o = options(e)[st.ex[i].opt]
  // An alternative takes what it doesn't say from the exercise it replaces.
  return o === e ? e : { s: e.s, r: e.r, k: e.k, lo: e.lo, hi: e.hi, ...o }
}
/** The Alternative button: 1, 2, 3 and then the original again. */
export const nextOption = (e, opt) => (opt + 1) % options(e).length
export const altLabel = (e, opt) => (opt ? `Alt ${opt}/${options(e).length - 1}` + (nextOption(e, opt) ? '' : ' → original') : 'Alternative')
export const doneSets = (x, o = x.opt) => x.done[o] ?? []
export const anySets = (x) => Object.values(x.done).some((s) => s.length)
/** Sets asked for on the shown option: what was done on another one counts. */
export const wanted = (plan, st, i) => {
  const x = st.ex[i]
  const other = Object.entries(x.done).reduce((n, [o, s]) => n + (+o === x.opt ? 0 : s.length), 0)
  return Math.max(1, (option(plan, st, i).s ?? 1) - other)
}
export const closed = (x) => x.over || Boolean(x.skip)

/** The next exercise still open after i: the ones put off come last. */
export function nextOpen(st, i) {
  const n = st.ex.length
  const order = [...Array(n).keys()].map((k) => (i + 1 + k) % n).filter((k) => k !== i || !closed(st.ex[k]))
  const open = order.filter((k) => !closed(st.ex[k]))
  return open.find((k) => !st.ex[k].later && k !== i) ?? open.find((k) => k !== i) ?? open[0] ?? -1
}

/** Where the wheels start: this exercise's last set, else the plan. */
export function starting(o, sets) {
  const last = sets.at(-1), n = sets.length
  if (o.up && n < o.up[0] && !last) return { kg: o.up[1], val: o.up[2] }
  if (last && !(o.up && n === o.up[0])) return { kg: last.kg, val: last.val }
  return { kg: o.w ?? null, val: o.k === 'r' ? (o.lo ?? o.hi ?? 10) : (o.lo ?? 30) }
}

/** The weights on the wheel: those there are (a list, or a step). */
export function kgList(now, u) {
  const s = new Set([now ?? 0])
  if (Array.isArray(u)) { u.forEach((k) => s.add(k)); return [...s].sort((a, b) => a - b) }
  if (u > 0) { for (let i = 0; i * u <= 200; i++) s.add(+(i * u).toFixed(2)); return [...s].sort((a, b) => a - b) }
  for (let k = 0; k <= 30; k++) s.add(k)
  for (let k = 0; k <= 200; k += 2.5) s.add(k)
  return [...s].sort((a, b) => a - b)
}
export function valList(kind, now) {
  const s = new Set([now])
  if (kind === 'r') for (let k = 1; k <= 50; k++) s.add(k)
  else if (kind === 'm') for (let k = 1; k <= 90; k++) s.add(k)
  else for (let k = 5; k <= 300; k += 5) s.add(k)
  return [...s].sort((a, b) => a - b)
}

export const num = (x) => String(+(+x).toFixed(2))
export function target(o) {
  const range = o.hi && o.hi !== o.lo ? `${num(o.lo)}–${num(o.hi)}` : num(o.lo ?? o.hi ?? 0)
  const each = o.p ? ' each side' : ''
  const kg = o.w ? ` · ${num(o.w)} kg` : o.w === 0 ? ' · pick a light weight' : ''
  if (o.up && o.s > o.up[0]) return `${o.up[0]} × ${o.up[2]}–${o.up[3]} · ${num(o.up[1])} kg, then ${o.s - o.up[0]} × ${range} · ${num(o.w)} kg`
  if (o.up) return `${o.s} × ${o.up[2]}–${o.up[3]}${each} · ${num(o.up[1])} kg`
  if (o.k === 'm') return `${range} min${o.s > 1 ? ` × ${o.s}` : ''}${o.z ? ` · ${o.z}` : ''}`
  return `${o.s ?? 1} × ${range}${o.k === 's' ? ' s' : ''}${each}${kg}${o.z ? ` · ${o.z}` : ''}`
}
export const setText = (s, k) => (s.kg ? `${num(s.kg)} kg × ` : '') + num(s.val) + (k === 'm' ? ' min' : k === 's' ? ' s' : s.kg ? '' : ' reps')

const FEEL = { e: 'easy', r: 'right', h: 'hard', f: 'failed' }
/** One past session in words: "5 kg × 15, 14" and how it felt. */
export function past([day, f, kg, vals], k) {
  const unit = k === 'm' ? ' min' : k === 's' ? ' s' : ''
  const groups = []
  vals.forEach((v, i) => {
    const w = Array.isArray(kg) ? kg[i] : kg
    if (groups.at(-1)?.w === w) groups.at(-1).v.push(num(v)); else groups.push({ w, v: [num(v)] })
  })
  const text = groups.map((g) => (g.w ? `${num(g.w)} kg × ` : '') + g.v.join(', ') + unit + (g.w || unit ? '' : ' reps')).join(' · ')
  const d = new Date(day * 864e5)
  return { date: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), text, feel: FEEL[f] ?? '' }
}

/** Where to scroll a row of buttons after a tap at x (from the row's left):
 *  the next one comes under the finger, or the one before if the tap was on
 *  the left. `chips`: [left, width] of each, in the row's own length. */
export function follow(chips, i, x, view, now) {
  const end = Math.max(0, chips.at(-1)[0] + chips.at(-1)[1] + 8 - view)
  const next = chips[x > view / 2 ? i + 1 : i - 1] ?? chips[i]
  const [left, width] = next
  let to = next === chips[i] ? now : left + width / 2 - x
  to = Math.max(to, left + width + 8 - view)      // all of it on the screen
  to = Math.min(to, left - 8)
  return Math.round(Math.max(0, Math.min(end, to)))
}

export function result(plan, st, now) {
  const sec = (ms) => Math.round(ms / 1000)
  const b = sec(st.start || now), when = (t) => Math.max(0, sec(t) - b)
  const out = { v: 1, i: plan.i, b, f: sec(now), x: [] }
  if (st.note.trim()) out.n = st.note.trim()
  st.ex.forEach((x, e) => {
    const all = Object.entries(x.done).filter(([, s]) => s.length)
    for (const [o, sets] of all) {
      const opt = options(plan.e[e])[o]
      const r = { e, o: +o, k: opt.k ?? plan.e[e].k, s: sets.map((s) => [s.kg || null, s.val, when(s.t)]), t: sec(sets.at(-1).t) }
      if (+o === x.opt || all.length === 1) {
        if (x.feel) r.f = x.feel
        if (x.note.trim() && !x.skip) r.n = x.note.trim()
      }
      out.x.push(r)
    }
    if (x.skip || !all.length) {
      const r = { e, q: x.skip || 'Not done' }
      if (x.skip && x.note.trim()) r.n = x.note.trim()
      out.x.push(r)
    }
  })
  if (st.log?.length) out.l = st.log.map(([t, ...rest]) => [when(t), ...rest])
  return out
}

const size = (s) => new TextEncoder().encode(s).length
/** As text, within what Telegram carries: the taps' times go first (the sets keep theirs), then the notes' ends. */
export function pack(res, most = MAX_BYTES) {
  let text = JSON.stringify(res)
  if (size(text) > most) { const { l, ...rest } = res; res = rest; text = JSON.stringify(res) }
  for (let max = 100; size(text) > most && max >= 0; max -= 20) {
    const cut = (r) => (r.n ? { ...r, n: [...r.n].slice(0, max).join('') } : r)
    text = JSON.stringify({ ...cut(res), x: res.x.map(cut) })
  }
  return text
}
