// The workout itself, with no page in it: reading the plan from the link,
// what has been done so far, and the result that goes back to the chat.
//
// Plan (written by the bot, deflated, base64url, after the # of the link):
//   {v:1, i:id, d:"YYYY-MM-DD", t:title, w:where, c:coach, e:[exercise]}
// exercise: {n:name, c:clip, k:"r"|"s"|"m" (reps, seconds, minutes), s:sets,
//   lo, hi, w:kg (missing = bodyweight, 0 = choose), r:rest seconds,
//   q:cue, p:1 per side, z:setting ("Speed 4.5"), a:[exercise],
//   u:[weights there are] or a step in kg, up:[n, kg, lo, hi] (the first n
//   sets go heavier than w), y:why the weight changed, j:how close to the
//   next one, h:[session] oldest first}
// session: [days since 1970, "e"|"r"|"h"|"f"|"" how it felt, kg or [kg per
//   set] (0 = none), [reps or seconds or minutes per set]]
// Result: {v:1, i:id, b:start, f:end, n:note, x:[
//   {e:index, o:option, k:kind, s:[[kg|null, value]], t:time, f:feel, n:note} |
//   {e:index, q:reason, n:note}]}

export const MAX_BYTES = 4096                 // what Telegram carries back
export const FEELS = ['easy', 'right', 'hard', 'failed']
export const REASONS = ['Too hard', 'Pain or discomfort', 'Machine busy', 'No time', 'Not feeling it', 'Other']

export async function readPlan(hash) {
  const code = hash.replace(/^#/, '').split(/[?&]/)[0]
  if (!/^[\w-]{20,}$/.test(code)) return null
  const bin = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const text = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
  const plan = JSON.parse(text)
  if (plan?.v !== 1 || !plan.i || !Array.isArray(plan.e) || !plan.e.length) return null
  return plan
}

export const fresh = (plan) => ({ v: 1, id: plan.i, start: 0, cur: 0, rest: 0, note: '', sent: 0, at: 0,
  ex: plan.e.map(() => ({ opt: 0, done: {}, feel: '', note: '', skip: '', over: false, later: false })) })

export const options = (e) => [e, ...(e.a ?? [])]
export const option = (plan, st, i) => {
  const e = plan.e[i], o = options(e)[st.ex[i].opt]
  // An alternative takes what it doesn't say from the exercise it replaces.
  return o === e ? e : { s: e.s, r: e.r, k: e.k, lo: e.lo, hi: e.hi, ...o }
}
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
  const out = { v: 1, i: plan.i, b: sec(st.start || now), f: sec(now), x: [] }
  if (st.note.trim()) out.n = st.note.trim()
  st.ex.forEach((x, e) => {
    const all = Object.entries(x.done).filter(([, s]) => s.length)
    for (const [o, sets] of all) {
      const opt = options(plan.e[e])[o]
      const r = { e, o: +o, k: opt.k ?? plan.e[e].k, s: sets.map((s) => [s.kg || null, s.val]), t: sec(sets.at(-1).t) }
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
  return out
}

const size = (s) => new TextEncoder().encode(s).length
/** As text, within what Telegram carries: only the notes are ever cut. */
export function pack(res) {
  let text = JSON.stringify(res)
  for (let max = 100; size(text) > MAX_BYTES && max >= 0; max -= 20) {
    const cut = (r) => (r.n ? { ...r, n: [...r.n].slice(0, max).join('') } : r)
    text = JSON.stringify({ ...cut(res), x: res.x.map(cut) })
  }
  return text
}
