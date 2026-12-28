import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { createCipheriv, randomBytes } from 'node:crypto'
import * as S from '../src/session.js'

const plan = { v: 1, i: '20270101-ab12', d: '2027-01-01', t: 'Test day', c: 'Coach', e: [
  { n: 'Chest press machine', c: 'machine-chest-press', k: 'r', s: 3, lo: 12, hi: 15, w: 15, r: 75, a: [{ n: 'Cable press', w: 5 }, { n: 'Floor press', w: 6, lo: 10 }] },
  { n: 'Bike', k: 'm', s: 1, lo: 8 }, { n: 'Dead bug', k: 'r', s: 2, lo: 6, p: 1 }] }
const code = (p) => deflateRawSync(Buffer.from(JSON.stringify(p))).toString('base64url')

test('the plan survives the link, with what Telegram adds after it', async () => {
  for (const tail of ['', '?tgWebAppVersion=9.0&tgWebAppPlatform=ios', '&tgWebAppData=x']) {
    assert.deepEqual(await S.readPlan('#' + code(plan) + tail), plan)
  }
  assert.equal(await S.readPlan(''), null)
  assert.equal(await S.readPlan('#tgWebAppData=abc'), null)
  assert.equal(await S.readPlan('#demo'), null)
})

test('an alternative fills its gaps from the exercise, and sets already done count', () => {
  const st = S.fresh(plan)
  st.ex[0].done[0] = [{ kg: 15, val: 12, t: 1000 }]
  st.ex[0].opt = 1
  const o = S.option(plan, st, 0)
  assert.equal(o.n, 'Cable press'); assert.equal(o.lo, 12); assert.equal(o.s, 3); assert.equal(o.r, 75)
  assert.equal(o.c, undefined)          // never the replaced exercise's animation
  assert.equal(o.q, undefined)          // nor its cue
  assert.equal(S.wanted(plan, st, 0), 2)
})

test('the ones put off come last', () => {
  const st = S.fresh(plan)
  st.ex[0].later = true
  assert.equal(S.nextOpen(st, 0), 1)
  st.ex[1].over = true
  assert.equal(S.nextOpen(st, 1), 2)
  st.ex[2].skip = 'No time'
  assert.equal(S.nextOpen(st, 2), 0)
  st.ex[0].over = true
  assert.equal(S.nextOpen(st, 0), -1)
})

test('wheels start at the plan, then at the last set', () => {
  assert.deepEqual(S.starting(plan.e[0], []), { kg: 15, val: 12 })
  assert.deepEqual(S.starting(plan.e[0], [{ kg: 17.5, val: 10 }]), { kg: 17.5, val: 10 })
  assert.deepEqual(S.starting(plan.e[2], []), { kg: null, val: 6 })
  assert.ok(S.kgList(7.25).includes(7.25)); assert.ok(S.kgList(0).includes(2.5)); assert.ok(S.kgList(0).includes(200))
})

test('the result: both options of a swap, the skip and its reason', () => {
  const st = S.fresh(plan)
  st.start = 1_000_000
  Object.assign(st.ex[0], { opt: 1, over: true, feel: 'easy', note: 'smooth', done: { 0: [{ kg: 15, val: 12, t: 2_000_000 }], 1: [{ kg: 5, val: 15, t: 3_000_000 }] } })
  Object.assign(st.ex[1], { skip: 'Machine busy', note: 'all taken' })
  const r = S.result(plan, st, 4_000_000)
  assert.deepEqual(r.x, [
    { e: 0, o: 0, k: 'r', s: [[15, 12, 1000]], t: 2000 },
    { e: 0, o: 1, k: 'r', s: [[5, 15, 2000]], t: 3000, f: 'easy', n: 'smooth' },
    { e: 1, q: 'Machine busy', n: 'all taken' }, { e: 2, q: 'Not done' }])
})

test('stopped halfway: the sets done and the reason both go', () => {
  const st = S.fresh(plan)
  Object.assign(st.ex[0], { skip: 'Pain or discomfort', done: { 0: [{ kg: 15, val: 8, t: 2_000_000 }] } })
  const x = S.result(plan, st, 4_000_000).x.filter((r) => r.e === 0)
  assert.equal(x.length, 2); assert.equal(x[1].q, 'Pain or discomfort')
})

test('never more than Telegram carries: the sets always arrive', () => {
  const big = { ...plan, e: Array(14).fill(plan.e[0]) }
  const st = S.fresh(big)
  st.ex.forEach((x) => { x.note = 'बहुत भारी था '.repeat(12); x.done[0] = Array(5).fill({ kg: 22.5, val: 12, t: 1.8e12 }) })
  const text = S.pack(S.result(big, st, 1.8e12))
  assert.ok(new TextEncoder().encode(text).length <= S.MAX_BYTES)
  assert.equal(JSON.parse(text).x.length, 14); assert.equal(JSON.parse(text).x[13].s.length, 5)
})

test('what the target says', () => {
  assert.equal(S.target(plan.e[0]), '3 × 12–15 · 15 kg')
  assert.equal(S.target(plan.e[1]), '8 min')
  assert.equal(S.target(plan.e[2]), '2 × 6 each side')
  assert.equal(S.target({ k: 's', s: 2, lo: 15, p: 1 }), '2 × 15 s each side')
})

test('going up one set at a time: heavier first, then the usual weight', () => {
  const o = { n: 'Curl', k: 'r', s: 3, lo: 12, hi: 15, w: 5, u: [2.5, 5, 7.5, 10, 15], up: [1, 7.5, 8, 10] }
  assert.equal(S.target(o), '1 × 8–10 · 7.5 kg, then 2 × 12–15 · 5 kg')
  assert.deepEqual(S.starting(o, []), { kg: 7.5, val: 8 })
  assert.deepEqual(S.starting(o, [{ kg: 7.5, val: 9 }]), { kg: 5, val: 12 })
  assert.deepEqual(S.starting(o, [{ kg: 7.5, val: 9 }, { kg: 5, val: 14 }]), { kg: 5, val: 14 })
  assert.equal(S.target({ ...o, s: 1 }), '1 × 8–10 · 7.5 kg')
})

test('the wheel has the weights there are', () => {
  assert.deepEqual(S.kgList(5, [2.5, 5, 7.5, 10, 15]), [2.5, 5, 7.5, 10, 15])
  assert.deepEqual(S.kgList(14, 2).slice(0, 4), [0, 2, 4, 6])
  assert.ok(!S.kgList(14, 2).includes(15)); assert.ok(S.kgList(15, 2).includes(15)); assert.equal(S.kgList(14, 2).at(-1), 200)
})

test('past sessions in words', () => {
  assert.deepEqual(S.past([20815, 'e', 5, [15, 14]], 'r'), { date: '28 Dec', text: '5 kg × 15, 14', feel: 'easy' })
  assert.equal(S.past([20815, 'h', [7.5, 5, 5], [9, 13, 12]], 'r').text, '7.5 kg × 9 · 5 kg × 13, 12')
  assert.equal(S.past([20815, '', 0, [6, 6]], 'r').text, '6, 6 reps')
  assert.equal(S.past([20815, 'r', 0, [8]], 'm').text, '8 min')
})

test('the row of forms: the next one comes under the finger', () => {
  const chips = [[8, 110], [124, 170], [300, 150], [456, 120], [582, 140]]
  const under = (i, x, now = 0) => { const to = S.follow(chips, i, x, 374, now); return chips.findIndex(([l, w]) => x + to >= l && x + to <= l + w) }
  assert.equal(under(2, 340), 3)
  assert.equal(under(3, 340), 4)
  assert.equal(S.follow(chips, 4, 340, 374, 356), 356)
  assert.equal(under(2, 60, 280), 1)
  assert.equal(S.follow(chips, 0, 60, 374, 0), 0)
})

test('Alternative goes 1/3, 2/3, 3/3 and back to the original', () => {
  const e = { n: 'A', a: [{ n: 'B' }, { n: 'C' }, { n: 'D' }] }
  const seen = []
  for (let opt = 0, i = 0; i < 5; i++, opt = S.nextOption(e, opt)) seen.push(S.options(e)[opt].n + ' ' + S.altLabel(e, opt))
  assert.deepEqual(seen.map((s) => s[0]).join(''), 'ABCDA')
  assert.match(seen[1], /Alt 1\/3$/); assert.match(seen[3], /Alt 3\/3/); assert.equal(seen[4], 'A Alternative')
  assert.equal(S.nextOption({ n: 'A', a: [{ n: 'B' }] }, 1), 0)
})

test('a clip named as its exercise travels as 1', async () => {
  const p = { v: 1, i: '20270101-ab12', e: [{ n: 'Neck rotation (right)', c: 1, k: 'r', lo: 5, a: [{ n: 'Svend press', c: 1 }, { n: 'X', c: 'other' }] }] }
  const e = (await S.readPlan('#' + code(p))).e[0]
  assert.deepEqual([e.c, e.a[0].c, e.a[1].c], ['neck-rotation-right', 'svend-press', 'other'])
})

test('the timer: ends at its time also when the page was closed, pauses, and counts what was done', () => {
  const at = 1e12, min = 6e4, run = S.startRun(1, 0, 10, at)
  assert.equal(S.leftOf(run, at + 4 * min), 6 * min)
  assert.deepEqual(S.ranFor(run, at + 3 * 60 * min), { val: 10, t: at + 10 * min })
  const held = S.pauseRun(run, at + 4 * min)
  assert.equal(S.leftOf(held, at + 50 * min), 6 * min)
  const on = S.goOn(held, at + 50 * min)
  assert.deepEqual(S.ranFor(on, at + 60 * min), { val: 10, t: at + 56 * min })
  assert.equal(S.ranFor(run, at + 20e3), null)
  assert.equal(S.ranFor(run, at + 7.4 * min).val, 7)
  assert.equal(S.ranFor(held, at + 90 * min).val, 4)
})

test('everything he puts in has its time', () => {
  const st = S.fresh(plan), at = 1.8e12
  st.start = at; S.mark(st, at, 's')
  st.ex[0].done[0] = [{ kg: 15, val: 12, t: at + 60e3 }, { kg: 15, val: 11, t: at + 200e3 }]
  S.mark(st, at + 90e3, 'n', 0); S.mark(st, at + 95e3, 'n', 0); S.mark(st, at + 210e3, 'f', 0); S.mark(st, at + 220e3, 'a', 1, 1)
  const r = S.result(plan, st, at + 300e3)
  assert.deepEqual(r.x[0].s, [[15, 12, 60], [15, 11, 200]])
  assert.deepEqual(r.l, [[0, 's', -1], [95, 'n', 0], [210, 'f', 0], [220, 'a', 1, 1]])
  for (let i = 0; i < 199; i++) S.mark(st, at + i * 1e3, 'a', i % 3, i)
  st.ex.forEach((x) => { x.note = 'é'.repeat(140); x.skip = 'Other' })
  const text = S.pack(S.result(plan, st, at + 300e3))
  assert.ok(new TextEncoder().encode(text).length <= S.MAX_BYTES)
  assert.equal(JSON.parse(text).x[0].s[1][2], 200)
})

test('the fixed link: the locked week opens with its key only, and altered data never does', async () => {
  const key = randomBytes(32), n = randomBytes(12), week = { v: 1, at: 1.8e9, c: 'Coach', days: { '2027-01-01': { p: plan }, '2027-01-02': { r: 'Walk' } } }
  const c = createCipheriv('aes-256-gcm', key, n); c.setAAD(Buffer.from('week1'))
  const d = Buffer.concat([c.update(deflateRawSync(JSON.stringify(week))), c.final(), c.getAuthTag()])
  const text = JSON.stringify({ v: 1, n: n.toString('base64url'), d: d.toString('base64url') })
  const at = S.weekLink(`#w.${'ab12'.repeat(8)}.${key.toString('base64url')}`)
  assert.equal(at.gist, 'ab12'.repeat(8))
  assert.deepEqual(await S.readWeek(text, at.key), week)
  await assert.rejects(S.readWeek(text, randomBytes(32).toString('base64url')))
  d[5] ^= 1
  await assert.rejects(S.readWeek(JSON.stringify({ v: 1, n: n.toString('base64url'), d: d.toString('base64url') }), at.key))
  for (const bad of ['', '#demo', '#w.abc.def', '#w.' + 'ab12'.repeat(8), '#' + code(plan)]) assert.equal(S.weekLink(bad), null)
})

test('results to paste: packed, one message long, the sets always in', async () => {
  const big = { ...plan, e: Array(14).fill(plan.e[0]) }, st = S.fresh(big)
  st.start = 1.8e12
  st.ex.forEach((x, i) => { x.note = randomBytes(60).toString('base64'); x.done[0] = Array.from({ length: 5 }, (_, j) => ({ kg: 22.5, val: 12, t: 1.8e12 + (i * 5 + j) * 61e3 })) })
  for (let i = 0; i < 200; i++) S.mark(st, 1.8e12 + i * 7777, 'a', i % 14, i % 3)
  const text = await S.packCopy(S.result(big, st, 1.8e12 + 5e6))
  assert.ok(text.length <= 4000, String(text.length)); assert.match(text, /^workout:z[\w-]+$/)
  const back = JSON.parse(inflateRawSync(Buffer.from(text.slice(9), 'base64url')))
  assert.equal(back.x.length, 14); assert.deepEqual(back.x[13].s[4], [22.5, 12, 69 * 61])
})

test('days are the phone\'s own days', () => {
  assert.equal(S.dayKey(new Date(2027, 0, 5, 0, 5)), '2027-01-05')
  assert.equal(S.dayKey(S.dayDate('2027-03-01')), '2027-03-01')
})

test('the treadmill: speed and incline in the plan, on the wheels, in the set and in the result', () => {
  const p = { ...plan, e: [{ n: 'Treadmill walk', k: 'm', s: 1, lo: 10, v: 4.5, g: 0, vx: 7 }, { n: 'Treadmill walk', k: 'm', s: 1, lo: 10, z: 'incline 0, speed 4.5-5' }, { n: 'Bike', k: 'm', s: 1, lo: 8, z: 'easy' }] }
  const st = S.fresh(p); st.start = 1e12
  assert.equal(S.target(S.option(p, st, 0)), '10 min at 4.5 km/h · incline 0')
  assert.equal(S.target(S.option(p, st, 1)), '10 min at 4.5 km/h · incline 0')      // an older plan: only in words
  assert.equal(S.target(S.option(p, st, 2)), '8 min · easy'); assert.equal(S.starting(S.option(p, st, 2), []).v, undefined)
  assert.deepEqual(S.starting(S.option(p, st, 0), []), { kg: null, val: 10, v: 4.5, g: 0 })
  assert.deepEqual([S.speedList(4.5).at(0), S.speedList(4.5).at(-1), S.speedList(4.5).length, S.speedList(8.2).at(-1)], [1, 7, 61, 8.2])
  assert.deepEqual(S.inclineList(0), [0]); assert.deepEqual(S.inclineList(0, 2), [0, .5, 1, 1.5, 2])
  let run = S.startRun(0, 0, 10, 1e12, 4.5, 0)
  assert.deepEqual(S.ranFor(run, 1e12 + 6e5), { val: 10, t: 1e12 + 6e5, v: 4.5, g: 0 })
  run = S.changeRun(run, 1e12 + 240e3, 4.8); run = S.changeRun(run, 1e12 + 243e3, 5)     // on the way to 5
  run = S.pauseRun(run, 1e12 + 300e3); run = S.goOn(run, 1e12 + 400e3)
  const got = S.ranFor(run, 1e12 + 7e5)
  assert.deepEqual(got, { val: 10, t: 1e12 + 7e5, v: 5, g: 0, p: [[240, 4.5, 0], [360, 5, 0]] })
  assert.equal(S.setText(got, 'm'), '10 min at 4.5–5 km/h')
  assert.deepEqual(S.changeRun(S.changeRun(run, 1e12 + 5e5, 6), 1e12 + 502e3, 5).p, run.p)     // up and straight back
  st.ex[0].done[0] = [got]; st.ex[1].done[0] = [{ kg: null, val: 10, t: 1e12 + 5e3, v: 4.5, g: 0 }]
  const r = S.result(p, st, 1e12 + 8e5)
  assert.deepEqual(r.x[0].s, [[null, 10, 700, 5, 0, [[240, 4.5, 0], [360, 5, 0]]]]); assert.deepEqual(r.x[1].s, [[null, 10, 5, 4.5, 0]])
  assert.deepEqual({ ...S.past([20785, 'e', 0, [13], [[5, 8]], 111], 'm'), date: 0 }, { date: 0, text: '13 min at 5 km/h, incline 8', more: 'average 111 bpm', feel: 'easy' })
})
