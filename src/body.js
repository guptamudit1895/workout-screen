// "My body": which muscles were trained in the last 5 days, and how much.
//
// An item is one exercise of one day: {d: "YYYY-MM-DD", i: session id, c: clip, n: name, k: "r"|"s"|"m",
//   a: sets (or minutes), f: how it felt, b: 1 a warm-up, m: [[muscle, share]] when there is no clip}
// The coach's history comes packed: [days since 1970, id, clip or 0, name, k, a, "e"|"r"|"h"|"f"|"", b, m].
import * as S from './session.js'

export const DAYS = 5
// The day decides the shade: how much was done only moves it within the day's own band, so today is always
// redder than yesterday, however hard yesterday was.
export const BANDS = [[0.82, 1], [0.58, 0.72], [0.4, 0.5], [0.25, 0.32], [0.13, 0.18]]
const FEEL = { e: 'easy', r: 'right', h: 'hard', f: 'failed' }
const EFFORT = { easy: 0.75, right: 1, hard: 1.25, failed: 1.35 }
/** Under this (about one full set for the muscle) it was only touched on the way, or warmed up. */
export const LEAST = 0.8
const MINUTES = 5                             // of cardio count as one set

export const open = (rows) => (rows ?? []).map(([day, i, c, n, k, a, f, b, m]) =>
  ({ d: new Date(day * 864e5).toISOString().slice(0, 10), i, c: c === 1 ? S.slug(n) : c || '', n, k, a, f: FEEL[f] ?? '', b, m }))

/** What was done in a session on this phone. */
export function done(plan, st) {
  return st.ex.flatMap((x, e) => Object.entries(x.done).filter(([, s]) => s.length).map(([o, sets]) => {
    const one = S.options(plan.e[e])[o], k = one.k ?? plan.e[e].k
    return { d: S.dayKey(new Date(sets.at(-1).t)), i: plan.i, c: one.c || '', n: one.n, k, a: k === 'm' ? sets.reduce((n, s) => n + s.val, 0) : sets.length,
      f: +o === x.opt ? x.feel : '', b: plan.e[e].b }
  }))
}

/** The phone knows its own sessions best; the coach's copy of those is left out. */
export function merge(past, own) {
  const here = new Set(own.map((x) => x.i))
  return [...past.filter((x) => !x.i || !here.has(x.i)), ...own]
}

export const load = (x) => (x.k === 'm' ? x.a / MINUTES : x.a) * (EFFORT[x.f] ?? 0.9) * (x.b ? 0.5 : 1)

/** -> [{name, ago, level, load, did: [item], also: [days ago]}], the latest first, then the most. */
export function trained(items, catalog, now = new Date()) {
  const day = (key) => Math.round((S.dayDate(S.dayKey(now)) - S.dayDate(key)) / 864e5), by = {}
  for (const x of items) {
    const ago = day(x.d)
    if (ago < 0 || ago >= DAYS) continue
    for (const [name, share] of x.m ?? catalog[x.c]?.m ?? []) {
      const one = ((by[name] ??= {})[ago] ??= { load: 0, did: [] })
      one.load += load(x) * share
      if (share >= 0.3) one.did.push(x)
    }
  }
  return Object.entries(by).flatMap(([name, days]) => {
    const real = Object.keys(days).map(Number).filter((d) => days[d].load >= LEAST && days[d].did.length).sort((a, b) => a - b)
    if (!real.length) return []
    const [ago, ...also] = real, { load: much, did } = days[ago], [low, high] = BANDS[ago]
    return { name, ago, also, load: much, did, level: low + (high - low) * Math.min(1, much / 8) }
  }).sort((a, b) => a.ago - b.ago || b.load - a.load)
}

export const when = (ago, now = new Date()) => (ago === 0 ? 'today' : ago === 1 ? 'yesterday'
  : new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago).toLocaleDateString('en-GB', { weekday: 'long' }))
/** "Chest press machine: 3 sets, right" */
export const said = (x) => `${x.n}: ${x.k === 'm' ? `${S.num(x.a)} min` : `${x.a} set${x.a === 1 ? '' : 's'}`}${x.f ? `, ${x.f}` : ''}${x.b ? ' (warm-up)' : ''}`
