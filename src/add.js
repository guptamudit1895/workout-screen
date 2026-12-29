// "Add a workout": everything with a 3D, the most done and liked first, or one he types himself.
//
// The coach's list comes in the locked week as ex: {g: [weights], x: [[name, clip (1 = named as the exercise, 0 = none),
//   light 0 fine 1 go easy 2 risky 3 can't, weights index or -1, why, times done, liked 1/-1]], p: {index: exercise as in a plan}, no: [risky names without a 3D]}.
// What it doesn't name, the 3D catalog adds as "not checked" (light -1).
import * as S from './session.js'

export const MOST = 10
const MINUTES = /(^| )(walk|hiking|elliptical|arc-trainer|stair-climber|versaclimber|ski-erg|assault-bike|air-bike|bike|spinning|swim|jogging|(steady-state-)?rowing-machine|rowing-(intervals|sprint)|incline-treadmill-walk|steady-state-ride|treadmill-\w+|long-run|tempo-run|trail-run|running-intervals|running-cooldown|cycling-\w+|indoor-cycling-spin-bike|hill-climb-repeats|[a-z]+-swim|swim-[a-z-]+)( |$)/
const HOLD = /plank(?!-row)|hold|stretch|hang( |$)|wall-sit|balance( |$)|isometric|carry|battle-ropes|jump-rope|shadow-boxing|cow-face|foam-roller/
const WEIGHT = /dumbbell|barbell|cable|machine|kettlebell|plate|smith|landmine|medicine|hammer|weighted|loaded|t-bar|ez-bar|trap-bar|pulldown|pushdown|leg-press|hack|pendulum|preacher|skull|snatch|clean|deadlift|curl|press|shrug|row( |$)|raise|squat|sled|carry/
const NO_WEIGHT = /band|bodyweight|suspension|push-up|press-up|towel|backpack|treadmill|bike|rowing-machine|stair|sit-up|swim|stretch/
export const kindOf = (item) => { const s = `${item.c || ''} ${S.slug(item.n)}`; return MINUTES.test(s) ? 'm' : HOLD.test(s) ? 's' : 'r' }
const title = (clip) => { const s = clip.replace(/-/g, ' '); return s[0].toUpperCase() + s.slice(1) }
const RANK = { 0: 0, 1: 1, '-1': 2, 2: 3, 3: 4 }
const score = (x) => x.times + 3 * x.liked

export function items(ex, catalog) {
  const out = (ex?.x ?? []).map(([n, c, light, u, why, times, liked], i) => ({ n, c: c === 1 ? S.slug(n) : c || '', light, u: ex.g[u] ?? null, why, times, liked, p: ex.p?.[i] ?? null }))
  const have = new Set(out.map((x) => x.c))
  for (const c of Object.keys(catalog)) if (!have.has(c)) out.push({ n: title(c), c, light: -1, u: null, why: '', times: 0, liked: 0, p: null, far: 1 })
  return out.sort((a, b) => Math.max(0, score(b)) - Math.max(0, score(a)) || RANK[a.light] - RANK[b.light] || a.n.localeCompare(b.n))
}
const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/** Each word he typed, in the name or in what it trains; the names first. `words(item)` = its muscles. */
export function find(all, text, words = () => '') {
  const q = plain(text)
  if (!q) return all
  const parts = q.split(' ').map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)), tight = q.replace(/ /g, '').replace(/s$/, '')
  const rank = (x) => {
    const n = plain(x.n)
    if (n.startsWith(q)) return 3
    if (parts.every((w) => n.includes(w)) || n.replace(/ /g, '').includes(tight)) return 2
    const more = `${n} ${plain(x.c)} ${plain(words(x))}`
    return parts.every((w) => more.includes(w)) ? 1 : 0
  }
  const mine = (x) => (score(x) > 0 ? 1 : 0)      // what he does, before what only sounds alike
  return all.map((x) => [rank(x), x]).filter(([r]) => r).sort((a, b) => mine(b[1]) - mine(a[1]) || b[0] - a[0]).map(([, x]) => x)
}

/** The exercise as a plan has it. What he has done keeps its weight, sets and history. */
export function make(item) {
  const k = kindOf(item), s = `${item.c || ''} ${S.slug(item.n)}`, base = { n: item.n, ...(item.c ? { c: item.c } : {}), ad: 1 }
  const q = item.why && item.light > 0 ? { q: `For your back: ${item.why}` } : {}
  if (item.p) return { ...base, ...item.p, ...(item.c ? { c: item.c } : {}), ...q }
  const kg = item.u != null || (item.far && k !== 'm' && WEIGHT.test(s) && !NO_WEIGHT.test(s)) ? { w: 0, ...(item.u != null ? { u: item.u } : {}) } : {}
  if (k === 'm') return { ...base, k, s: 1, lo: 10, ...q }
  return k === 's' ? { ...base, k, s: 2, lo: 30, r: 45, ...kg, ...q } : { ...base, k, s: 3, lo: 12, hi: 15, r: 75, ...kg, ...q }
}
const bag = (n) => plain(n).split(' ').map((w) => w.replace(/s$/, '')).sort().join(' ')
/** What is known about a name he types: {light, why}, from the list or the coach's red ones without a 3D. */
export function known(name, all, ex) {
  const b = bag(name), same = b && all.find((x) => bag(x.n) === b)
  return same || (b && ex?.no?.some((n) => bag(n) === b) ? { light: 2, why: '' } : null)
}
/** One he typed. A name that is in the list takes its 3D from there. */
export function custom({ n, k, s, val, kg }, all) {
  const name = String(n).replace(/\s+/g, ' ').trim().slice(0, 70)
  if (!name) return null
  const same = all.find((x) => bag(x.n) === bag(name))
  return { n: same?.n ?? name, ...(same?.c ? { c: same.c } : {}), k, s: k === 'm' ? 1 : s, lo: val, ...(k === 'm' ? {} : { r: 75 }), ...(k !== 'm' && kg ? { w: kg } : {}), ...(same?.u ? { u: same.u } : {}), ad: 1, ...(same ? {} : { cu: 1 }) }
}

/** -> the plan with it at the end; what he added is also kept with what he has done. The coach's plan itself never changes. */
export function put(plan, st, e) {
  st.ad = [...(st.ad ?? []), e]
  st.ex.push(S.blank())
  st.sent = 0; st.final = 0
  return { ...plan, e: [...plan.e, e] }
}
/** Takes one out again: only one he added, with nothing done on it. */
export function drop(plan, st, i) {
  if (!plan.e[i]?.ad || S.anySets(st.ex[i]) || st.run?.e === i) return plan
  st.ad.splice(plan.e.slice(0, i).filter((e) => e.ad).length, 1)
  st.ex.splice(i, 1)
  st.log = (st.log ?? []).filter((x) => x[2] !== i).map((x) => (x[2] > i ? [x[0], x[1], x[2] - 1, ...x.slice(3)] : x))
  if (st.run?.e > i) st.run.e--
  if (st.cur > i || st.cur >= st.ex.length) st.cur--
  return { ...plan, e: plan.e.filter((_, k) => k !== i) }
}
/** Opened again: the coach's plan plus what he added to it. */
export const again = (plan, st) => (st?.ad?.length && st.ex.length === plan.e.length + st.ad.length ? { ...plan, e: [...plan.e, ...st.ad] } : plan)
export const without = (plan) => ({ ...plan, e: plan.e.filter((e) => !e.ad) })
