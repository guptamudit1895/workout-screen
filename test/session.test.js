import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import * as S from '../src/session.js'
import * as B from '../src/body.js'
import * as A from '../src/add.js'
import { lock, put } from '../src/send.js'
import { DEMO } from '../src/demo.js'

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

test('the timer goes on past its minutes, also with the page closed, pauses, and counts what was done', () => {
  const at = 1e12, min = 6e4, run = S.startRun(1, 0, 10, at)
  assert.equal(S.leftOf(run, at + 4 * min), 6 * min)
  assert.deepEqual(S.ranFor(run, at + 15.2 * min), { val: 15, t: at + 15.2 * min })       // 15 instead of 10
  assert.equal(S.leftOf(run, at + 15 * min), 0); assert.equal(S.ranMs(run, at + 15 * min), 15 * min)
  const late = S.pauseRun(run, at + 15 * min)                                               // paused after its minutes
  assert.equal(S.ranFor(late, at + 40 * min).val, 15)
  assert.equal(S.ranFor(S.goOn(late, at + 40 * min), at + 43 * min).val, 18)
  const held = S.pauseRun(run, at + 4 * min)
  assert.equal(S.leftOf(held, at + 50 * min), 6 * min)
  assert.deepEqual(S.ranFor(S.goOn(held, at + 50 * min), at + 60 * min), { val: 14, t: at + 60 * min })
  assert.equal(S.ranFor(run, at + 20e3), null)
  assert.equal(S.ranFor(run, at + 7.4 * min).val, 7)
  assert.equal(S.ranFor(held, at + 90 * min).val, 4)
})

test('a forgotten timer counts the planned minutes and says so', () => {
  const at = 1e12, min = 6e4, run = S.startRun(1, 0, 10, at, 4.5, 0)
  assert.equal(S.forgotten(run, at + 70 * min), false); assert.equal(S.ranFor(run, at + 70 * min).val, 70)
  assert.equal(S.forgotten(run, at + 71 * min), true)
  assert.deepEqual(S.ranFor(run, at + 180 * min), { val: 10, t: at + 10 * min, v: 4.5, g: 0, left: 1 })
  assert.equal(S.forgotten(S.pauseRun(run, at + 12 * min), at + 500 * min), false)          // paused is not forgotten
})

test('speeds set after the planned minutes are in the set too', () => {
  const at = 1e12, min = 6e4
  let run = S.startRun(0, 0, 10, at, 4.5, 0)
  run = S.changeRun(run, at + 12 * min, 5)
  assert.deepEqual(S.ranFor(run, at + 20 * min), { val: 20, t: at + 20 * min, v: 4.5, g: 0, p: [[720, 4.5, 0], [480, 5, 0]] })
})

test('notes of the day: several, with their time, sent as lines, and never the first to be cut', () => {
  const st = S.fresh(plan), at = new Date(2027, 0, 1, 12, 20).getTime()
  assert.equal(S.used(st), false)
  assert.equal(S.addNote(st, '   ', at), false)
  S.addNote(st, ' Cat cow\n2 × 10 ', at); S.addNote(st, 'Foam roller 5 min', at + 60 * 6e4)
  assert.equal(S.used(st), true)
  assert.equal(S.result(plan, st, at).n, '12:20 PM Cat cow 2 × 10\n1:20 PM Foam roller 5 min')
  assert.deepEqual(S.result(plan, st, at).x, [])                          // a day with notes only can be sent
  st.ex.forEach((x) => { x.note = 'é'.repeat(700); x.skip = 'Other' })
  const cut = JSON.parse(S.pack(S.result(plan, st, at)))
  assert.match(cut.n, /Foam roller 5 min$/); assert.ok([...(cut.x[0].n ?? '')].length <= 100)
  for (let i = 0; i < 30; i++) S.addNote(st, 'x'.repeat(400), at)
  const text = S.pack(S.result(plan, st, at))
  assert.ok(new TextEncoder().encode(text).length <= S.MAX_BYTES); assert.match(JSON.parse(text).n, /cut here: too long to send\)$/)
})

test('a day saved by the page before this one opens with its note and its timer', () => {
  const old = { ...S.fresh(plan), note: 'Shoulder felt tight', at: 1.8e12, run: S.startRun(1, 0, 8, 1.8e12) }
  delete old.notes; delete old.draft
  const st = S.opened(old)
  assert.deepEqual(st.notes, [[1.8e12, 'Shoulder felt tight']]); assert.equal(st.note, ''); assert.equal(st.draft, '')
  assert.equal(S.ranFor(st.run, 1.8e12 + 11 * 6e4).val, 11)
  assert.deepEqual(S.opened(st).notes.length, 1)
})

test('what to do: every line is short, from two pages, and can be shown on its animation', () => {
  const data = (name) => JSON.parse(readFileSync(new URL(`../docs/data/${name}.json`, import.meta.url)))
  const cues = data('cues'), catalog = data('catalog'), places = Object.keys(data('regions'))
  for (const [id, { d, s }] of Object.entries(cues)) {
    assert.ok(d.length >= 3 && d.length <= 4, id); assert.ok(new Set(s.map((u) => new URL(u).host)).size >= 4, id + ' sources'); assert.ok(s.every((u) => u.startsWith('https://')), id)
    for (const [text, light, hold] of d) {
      assert.ok(text.length <= 28, `${id}: ${text}`)
      assert.ok(!catalog[id] || places.includes(light) || catalog[id].m.some(([m]) => m === light), `${id}: ${light}`)
      assert.ok([undefined, 0, 1].includes(hold), id)
    }
  }
  for (const e of DEMO.e) for (const o of [e, ...(e.a ?? [])]) assert.ok(cues[o.c], o.c)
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

const T0 = new Date(2027, 0, 10, 12), dayAgo = (n) => S.dayKey(new Date(2027, 0, 10 - n, 12))
const did = (over) => ({ d: dayAgo(0), i: 'a', c: '', n: 'Press', k: 'r', a: 3, f: 'right', m: [['Chest', 1]], ...over })

test('my body: today is always redder than any day before, however little was done', () => {
  for (let ago = 1; ago < B.DAYS; ago++) {
    const [near, far] = B.trained([did({ d: dayAgo(ago - 1), a: 1 }), did({ d: dayAgo(ago), a: 40, f: 'hard', m: [['Lats', 1]] })], {}, T0)
    assert.equal(near.name, 'Chest'); assert.ok(near.level > far.level, `${ago}`)
  }
  assert.deepEqual(B.trained([did({ d: dayAgo(B.DAYS) }), did({ d: dayAgo(-1) })], {}, T0), [], 'older, or not yet')
})

test('my body: an easy warm-up or a muscle only touched stays grey, and a day counts once', () => {
  assert.deepEqual(B.trained([did({ a: 2, f: 'easy', b: 1 })], {}, T0), [])
  assert.deepEqual(B.trained([did({ m: [['Neck', 0.1]] })], {}, T0), [])
  const [chest] = B.trained([did({}), did({ d: dayAgo(2), i: 'b' })], {}, T0)
  assert.deepEqual([chest.ago, chest.also, chest.did.length], [0, [2], 1])
  const day = Math.round(Date.UTC(2027, 0, 9) / 864e5), past = B.open([[day, 'a', 1, 'Leg Press', 'r', 3, 'h', 0], [day, 0, 0, 'Walk', 'm', 20, '', 0, [['Calves', 1]]]])
  assert.deepEqual([past[0].d, past[0].c, past[0].f, past[1].c], ['2027-01-09', 'leg-press', 'hard', ''])
  assert.deepEqual(B.merge(past, [did({})]).map((x) => x.n), ['Walk', 'Press'], 'the phone knows its own session best')
})

test('what goes out is locked: only the key of the link opens it, and it says nothing itself', async () => {
  const key = randomBytes(32), text = S.pack(S.result(plan, S.fresh(plan), 1.8e12)), box = await lock(text, key.toString('base64url'))
  assert.ok(!box.includes(plan.i) && box !== await lock(text, key.toString('base64url')))
  const { v, n, d } = JSON.parse(box), raw = Buffer.from(d, 'base64url')
  const open = (k) => { const c = createDecipheriv('aes-256-gcm', k, Buffer.from(n, 'base64url')); c.setAAD(Buffer.from('result1')); c.setAuthTag(raw.subarray(-16)); return Buffer.concat([c.update(raw.subarray(0, -16)), c.final()]) }
  assert.equal(v, 1); assert.equal(inflateRawSync(open(key)).toString(), text)
  assert.throws(() => open(randomBytes(32)))
})

test('sending: ok, try later, or the key is refused', async () => {
  const real = globalThis.fetch, to = { r: 'me/box', k: 'secret' }, seen = []
  const with_ = async (f) => { globalThis.fetch = async (...a) => { seen.push(a); return f() }; try { return await put(to, '{"v":1}', 5) } finally { globalThis.fetch = real } }
  const answer = (status, headers = {}) => () => new Response('', { status, headers })
  assert.equal(await with_(answer(201)), 'ok')
  for (const s of [401, 403, 404]) assert.equal(await with_(answer(s)), 'no', `${s}`)
  for (const s of [500, 409, 429]) assert.equal(await with_(answer(s)), 'later', `${s}`)
  assert.equal(await with_(answer(403, { 'x-ratelimit-remaining': '0' })), 'later')
  assert.equal(await with_(() => { throw new TypeError('offline') }), 'later')
  assert.match(seen[0][0], /repos\/me\/box\/contents\/in\/5-[\w-]{8}\.json$/); assert.ok(!seen[0][0].includes('secret') && !seen[0][1].body.includes('secret'))
})

const EX = { g: [[5, 10], 2], x: [['Dumbbell curl', 1, 0, 0, '', 4, 0], ['Barbell deadlift', 1, 2, 1, 'high: heavy hinge', 0, 0], ['Leg press', 'machine-leg-press', 1, 1, 'moderate', 1, 1], ['Plank', 'front-plank-on-elbows', 0, -1, '', 0, 0]], p: { 0: { k: 'r', s: 2, lo: 12, hi: 15, w: 5, u: [5, 10], h: [[20800, 'e', 5, [12, 12]]] } } }

test('add a workout: every 3D once, his most done and liked first, the risky and unchecked say so', () => {
  const catalog = JSON.parse(readFileSync(new URL('../docs/data/catalog.json', import.meta.url))), all = A.items(EX, catalog)
  assert.deepEqual(all.slice(0, 2).map((x) => x.n), ['Dumbbell curl', 'Leg press'], 'done 4 and 1 + liked: 4 each, the green one first')
  for (const c of Object.keys(catalog)) assert.equal(all.filter((x) => x.c === c).length, 1, c)
  assert.equal(all.find((x) => x.c === 'barbell-squat').light, -1)
  assert.deepEqual(A.items(undefined, {}), [])
  const names = (q) => A.find(all, q, (x) => (catalog[x.c]?.m ?? []).map(([m]) => m).join(' ')).map((x) => x.n)
  assert.equal(names('dumbbell curls')[0], 'Dumbbell curl'); assert.ok(names('pushup').includes('Push up')); assert.ok(names('BICEPS').includes('Dumbbell curl'), 'by muscle')
  assert.deepEqual(names('zzz'), []); assert.equal(names('  ').length, all.length)
  const kind = (c) => A.kindOf({ c, n: c })
  assert.deepEqual(['treadmill-walk', 'walk', 'indoor-cycling-spin-bike', 'elliptical', 'freestyle-swim', 'long-run', 'steady-state-rowing-machine'].map(kind), Array(7).fill('m'))
  assert.deepEqual(['front-plank-on-elbows', 'wall-sit', 'doorway-pec-stretch', 'dead-hang', 'farmers-carry'].map(kind), Array(5).fill('s'))
  assert.deepEqual(['walking-lunge', 'banded-monster-walk', 'dumbbell-row', 'air-squat', 'plank-row', 'heel-and-toe-walks', 'bicycle-crunches'].map(kind), Array(7).fill('r'))
})

test('add a workout: what he has done keeps its weight; the coach’s plan is never changed', () => {
  const all = A.items(EX, {}), st = S.fresh(plan), before = JSON.stringify(plan)
  const curl = A.make(all[0]), lift = A.make(all.find((x) => x.light === 2))
  assert.deepEqual([curl.w, curl.u, curl.h.length, curl.ad], [5, [5, 10], 1, 1]); assert.deepEqual([lift.w, lift.u, lift.q], [0, 2, 'For your back: high: heavy hinge'])
  st.start = 1.8e12; st.sent = 5; st.final = 5
  let p = A.put(plan, st, curl); p = A.put(p, st, A.custom({ n: ' Rope  climb ', k: 's', s: 2, val: 20, kg: 0 }, all))
  assert.equal(JSON.stringify(plan), before); assert.deepEqual([st.sent, st.final, p.e.length, st.ex.length], [0, 0, 5, 5])
  assert.deepEqual(A.again(plan, JSON.parse(JSON.stringify(st))).e, p.e, 'opened again'); assert.deepEqual(A.without(p).e, plan.e)
  // the second done, the first taken out: the numbers follow
  S.mark(st, 1.8e12 + 1e3, '+', 3); S.mark(st, 1.8e12 + 2e3, 'n', 4)
  st.ex[4].done[0] = [{ kg: null, val: 20, t: 1.8e12 + 6e4 }]; st.cur = 4
  assert.equal(S.result(p, st, 1.8e12 + 9e4).x.some((x) => x.e === 3), false, 'not done: not said')
  assert.equal(A.drop(p, st, 4), p, 'with a set it stays'); assert.equal(A.drop(p, st, 0), p, 'the coach’s own stays')
  p = A.drop(p, st, 3)
  const r = S.result(p, st, 1.8e12 + 9e4)
  assert.deepEqual(r.a, [{ e: 3, n: 'Rope climb', k: 's', u: 1 }]); assert.deepEqual(r.x.at(-1).s, [[null, 20, 60]]); assert.deepEqual([st.cur, st.ad.length], [3, 1])
  assert.deepEqual(r.l, [[2, 'n', 3]])
})

test('a custom exercise: a name in the list takes its 3D and weights; none without a name', () => {
  const all = A.items(EX, {})
  assert.deepEqual(A.custom({ n: 'dumbbell CURL', k: 'r', s: 4, val: 8, kg: 7.5 }, all), { n: 'Dumbbell curl', c: 'dumbbell-curl', k: 'r', s: 4, lo: 8, r: 75, w: 7.5, u: [5, 10], ad: 1 })
  assert.deepEqual(A.custom({ n: 'Zumba', k: 'm', s: 3, val: 25, kg: 5 }, all), { n: 'Zumba', k: 'm', s: 1, lo: 25, ad: 1, cu: 1 })
  const no = { no: ['Rope climb'] }
  assert.deepEqual([A.known('rope climbs', all, no)?.light, A.known('Deadlift barbell', all, no)?.light, A.known('Zumba', all, no), A.known(' ', all, no)], [2, 2, null, null], 'the custom form warns too')
  assert.equal(A.custom({ n: '   ', k: 'r', s: 3, val: 12, kg: 0 }, all), null)
})
