import * as S from './session.js'
import { wheel } from './wheel.js'
import { DEMO } from './demo.js'
import * as B from './body.js'
import { lock as seal, put } from './send.js'
import * as A from './add.js'

const tg = window.Telegram?.WebApp
const inside = Boolean(tg?.initData || (tg?.platform && tg.platform !== 'unknown'))
const keeps = Boolean(inside && tg.DeviceStorage && tg.isVersionAtLeast?.('9.0'))
const app = document.getElementById('app')
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const buzz = { tick: () => tg?.HapticFeedback?.selectionChanged(), done: () => tg?.HapticFeedback?.notificationOccurred('success'), tap: () => tg?.HapticFeedback?.impactOccurred('light') }

let week = null, day = '', got = 0          // the week behind a fixed link, the day shown, when it was read
let plan, st, catalog = {}, cues = {}, player = null, making = null
let copied = false
let view = 'list', editing = -1, now = {}, sheet = '', form = '', slow = false, why = '', lit = ''
let looked = '', top = 0, pick = null, own = null   // Add a workout: what he searched, how far down, the one looked at, the one he types

// ---- Telegram: size, colours, and no closing by a slip of the finger
function dress() {
  const dark = inside ? tg.colorScheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  if (!inside) return
  const bg = dark ? '#111417' : '#ffffff'
  for (const f of ['setHeaderColor', 'setBackgroundColor', 'setBottomBarColor']) try { tg[f]?.(bg) } catch { /* older app */ }
}
function fit() {
  const root = document.documentElement.style
  if (tg?.viewportStableHeight && inside) root.setProperty('--vh', tg.viewportStableHeight + 'px')
  const a = tg?.safeAreaInset, b = tg?.contentSafeAreaInset
  if (inside && a) { root.setProperty('--top', (a.top || 0) + (b?.top || 0) + 'px'); root.setProperty('--bottom', (a.bottom || 0) + (b?.bottom || 0) + 'px') }
}

// ---- what's been done is saved at every tap, twice: here and in Telegram
const key = () => 'w-' + plan.i.replace(/[^\w-]/g, '_')
function save() {
  st.at = Date.now()
  const text = JSON.stringify(st)
  try { localStorage.setItem(key(), text) } catch { /* private mode */ }
  try { if (keeps) tg.DeviceStorage.setItem(key(), text) } catch { /* older app */ }
  // A day begun from the fixed link stays as it was begun, also when the coach changes it meanwhile.
  if (week) try { localStorage.setItem('d-' + day, JSON.stringify({ at: st.at, plan })) } catch { /* private mode */ }
}
async function saved() {
  const read = (t) => { try { const s = JSON.parse(t); return s?.v === 1 && s.ex?.length === A.again(plan, s).e.length ? S.opened(s) : null } catch { return null } }
  let one = null
  try { one = read(localStorage.getItem(key())) } catch { /* none */ }
  const two = await new Promise((ok) => {
    setTimeout(() => ok(null), 700)
    try { if (keeps) tg.DeviceStorage.getItem(key(), (err, v) => ok(err ? null : read(v))); else ok(null) } catch { ok(null) }
  })
  const s = (two?.at ?? 0) > (one?.at ?? 0) ? two : one
  if (s) plan = A.again(plan, s)
  return s
}

// ---- the fixed link: the week, locked, from an unlisted file
const begun = (s) => S.used(s) || Boolean(s?.ad?.length)
const mine = (d) => {
  try {
    const { plan } = JSON.parse(localStorage.getItem('d-' + d)), s = JSON.parse(localStorage.getItem('w-' + plan.i.replace(/[^\w-]/g, '_')))
    return begun(s) ? { plan, s } : null
  } catch { return null }
}
async function loadWeek({ gist, key }) {
  const who = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : 'guptamudit1895'
  let text = null
  try {
    const r = await fetch(`https://gist.githubusercontent.com/${who}/${gist}/raw/week.json?t=${Math.floor(Date.now() / 6e4)}`, { cache: 'no-store', signal: AbortSignal.timeout(9000) })
    if (r.ok) text = await r.text()
  } catch { /* no signal, or GitHub is down: the last one read */ }
  if (text) try { const w = await S.readWeek(text, key); got = Date.now(); localStorage.setItem('w-week', text); return w } catch { /* the last good one */ }
  try { return { ...await S.readWeek(localStorage.getItem('w-week'), key), kept: true } } catch { return null }
}
/** Today; or yesterday's, if he is still in the middle of it past midnight. */
function today() {
  const now = new Date(), y = S.dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)), late = mine(y)
  return late && !late.s.sent && now - late.s.at < 4 * 36e5 ? y : S.dayKey(now)
}
async function openDay(d) {
  day = d
  const own = mine(d)
  plan = own?.plan ?? week.days[d]?.p ?? null
  st = plan ? (await saved()) ?? S.fresh(plan) : null
  view = !plan ? 'rest' : st.sent ? 'end' : st.start && st.ex.some((x) => !S.closed(x)) && !S.closed(X()) ? 'do' : 'list'
  sheet = ''; editing = -1
  draw()
  if (plan) warm()
}
/** The page was left open and is looked at again: a new day, or changes. Never in the middle of a workout. */
async function again(now) {
  if (!week || (st && begun(st) && !st.sent && day === today())) return
  if (['add', 'pick', 'own'].includes(view) || (!now && Date.now() - got < 6e4 && day === today())) return
  const w = await loadWeek(S.weekLink(location.hash))
  if (w) week = w
  const at = view
  if (at !== 'do') { await openDay(now ? day : today()); if (at === 'body') to('body') }
}
/** Earlier days done on this phone: not copied yet, or copied (ticked) but perhaps never pasted. */
const left = () => Array.from({ length: 13 }, (_, i) => S.dayKey(new Date(Date.now() - (i + 1) * 864e5))).filter(mine)
const named = (d, long) => S.dayDate(d).toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric' })
function days() {
  if (!week) return ''
  const now = S.dayKey(new Date()), all = [...new Set([...Object.keys(week.days).filter((d) => d >= now), ...left(), day, now])].sort()
  return `<div class="days">${all.map((d) => `<button data-day="${d}" class="${d === day ? 'on' : ''}${week.days[d]?.p || d < now ? '' : ' off'}">${d < now && mine(d)?.s.sent ? '✓ ' : ''}${d === now ? 'Today' : named(d)}</button>`).join('')}</div>`
}
function news() {
  if (!week) return ''
  const one = week.days[day] ?? {}, who = esc(week.c || 'Your coach'), at = new Date(week.at * 1000), old = Date.now() - at > 36 * 36e5, tips = []
  if (day < S.dayKey(new Date()) && st && !st.sent) tips.push(post() ? 'Not sent yet: finish it here, then send it.' : 'Not copied yet: finish it here, then copy your results.')
  if (one.x) tips.push(`${who} has already logged this one.`)
  if (one.u) tips.push('Not approved yet: this is the proposal.')
  if (one.w) tips.push(`${who} has to look at this day again. Until then: only the easy warm-up and a flat walk.`)
  if (old) tips.push(`${who} hasn’t updated this since then, so it doesn’t know how your body feels today. If anything hurts, do less.`)
  return `<p class="when">Updated ${esc(at.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }))}${week.kept ? ' · no connection, last saved copy' : ''} · <button data-a="reload">Check again</button></p>${tips.map((t) => `<p class="tip">${t}</p>`).join('')}`
}
function rest() {
  const one = week.days[day]
  app.innerHTML = `<div class="scroll">${tabs()}${days()}<h1>${one ? 'Rest day' : 'No plan for this day'}</h1><p class="sub">${esc(named(day, true))}</p>
    ${one ? (one.r ? `<p class="tip">${esc(one.r)}</p>` : '') : '<p class="tip">Nothing is saved for this day. Pick another day above, or go for an easy walk.</p>'}${news()}${credit}</div>`
}

// ---- the 3D figure: one canvas for the whole session, moved between screens
const canvas = document.createElement('canvas')
canvas.setAttribute('aria-label', 'The exercise in 3D. Drag to turn it.')
async function getPlayer() {
  making ??= import('./player/index.ts').then(({ ExercisePlayer }) => (player = new ExercisePlayer(canvas, { data: 'data', onBody: (name) => touch(name === lit ? '' : name) })))
  return making
}
let wants = ''
async function show(clip) {
  wants = clip
  const box = app.querySelector('.stage .none')
  if (!clip) return
  try {
    const p = await getPlayer()
    if (wants !== clip) return
    p.speed = slow ? 0.5 : 1
    room()
    await p.load(clip, 'male', (catalog[clip]?.m ?? []).map(([, share]) => share))
    if (wants === clip) box?.remove()
    move()
  } catch (e) {
    if (e?.name === 'AbortError' || wants !== clip) return
    if (box) box.textContent = 'The animation didn’t load. The numbers below work without it.'
  }
}
/** The figure stays clear of the bar above it and of the two lists below. */
function room() {
  if (view !== 'do' && view !== 'pick') return player?.margins(0, 0)
  const ways = app.querySelector('.ways')
  player?.margins(40, ways ? ways.offsetHeight + 8 : 0)
}
/** The figure moves and turns on every exercise, also before a timer is started or while it is paused. */
function move() { if (view === 'do' || view === 'pick') player?.play() }
async function warm() {
  try {
    const p = await getPlayer()
    for (const e of plan.e) for (const o of S.options(e)) if (o.c) await p.library.warm(o.c, 'male').catch(() => {})
  } catch { /* no 3D on this phone */ }
}

// ---- the parts of the screen
const X = () => st.ex[st.cur]
const O = (i = st.cur) => S.option(plan, st, i)
const timed = (i = st.cur) => O(i).k === 'm'
const running = () => (st.run?.e === st.cur ? st.run : null)
const overtime = (run) => S.leftOf(run, Date.now()) <= 0
const LEFT = 'timer left on: counted as planned, tap the set to correct it'
const tap = (...a) => S.mark(st, Date.now(), ...a)
const warmup = (i) => Boolean(plan.e[i].b)
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const elapsed = () => (st.start ? clock(Math.min(5 * 3600, (Date.now() - st.start) / 1000)) : '0:00')

const bar = () => `<div class="bar"><button data-a="list">List</button><div class="steps" aria-hidden="true">${st.ex.map((x, i) => `<i class="${x.skip ? 'skip' : x.over ? 'done' : i === st.cur ? 'now' : ''}"></i>`).join('')}</div><button data-a="list" id="time">${elapsed()}</button></div>`

/** What to do (green) and what to avoid (red), see-through over the foot of the picture; a tap shows it on the figure. */
const cuesOf = (o) => cues[o.c]?.d ?? cues[S.slug(o.n)]?.d ?? []
function ways(o) {
  const dos = cuesOf(o), marks = catalog[o.c]?.x ?? [], tag = o.c ? 'button' : 'span'
  const made = o.c ? `<span class="made">3D by ${esc(catalog[o.c]?.o ? plan.c || 'your coach' : 'cihataykas · GitHub')}</span>` : ''
  if (!dos.length && !marks.length) return made && `<div class="ways bare">${made}</div>`
  return `<div class="ways"><div class="side">${dos.length || marks.length ? `<div class="do"><${tag} class="on" data-form="">${dos.length ? 'Do' : 'Correct form'}</${tag}>${dos.map(([text], i) => `<${tag} data-do="${i}">${esc(text)}</${tag}>`).join('')}</div>` : ''}</div>
    <div class="side">${made}${marks.length ? `<div class="avoid"><b>Avoid</b>${marks.map(([id, , label]) => `<button data-form="${esc(id)}">${esc(S.brief(label))}</button>`).join('')}</div>` : ''}</div></div>`
}
/** Shows the good form (''), one thing to do ('do 2') or one mistake (its id) on the figure. */
function pose(what) {
  form = what
  for (const b of app.querySelectorAll('.ways button')) b.classList.toggle('on', what === (b.dataset.do ? 'do ' + b.dataset.do : b.dataset.form))
  const clip = catalog[wants]
  if (what.startsWith('do ')) {
    const [, light, hold] = cuesOf(view === 'pick' ? pick : O())[+what.slice(3)] ?? [], muscle = (clip?.m ?? []).findIndex(([m]) => m === light) + 1
    player?.cue({ ...(muscle ? { muscle } : { region: light }), ...(hold === undefined ? {} : { hold }) })
  } else {
    const m = (clip?.x ?? []).find(([id]) => id === what)
    player?.compare(m ? { id: m[0], region: m[1] } : null)
  }
  move()
}

function exercise() {
  const x = X(), o = O(), opts = S.options(plan.e[st.cur])
  const more = [timed() ? '<button data-a="did" id="did">Already done</button>' : '', warmup(st.cur) ? '' : '<button data-a="history">History</button>',
    opts.length > 1 ? `<button data-a="alt">${S.altLabel(plan.e[st.cur], x.opt)}</button>` : '', '<button data-a="later" id="later">Later</button>', plan.e[st.cur].ad ? '' : '<button data-a="skip">Skip</button>']
  app.innerHTML = `<div class="stage">${bar()}<div class="none">${o.c ? 'Loading…' : 'No animation for this one'}</div>
    ${o.c ? `<button class="slow" data-a="slow" aria-label="Speed">${slow ? '½×' : '1×'}</button>` : ''}${o.q ? `<p class="tell">${esc(o.q)}</p>` : ''}${ways(o)}</div>
  <div class="head">${warmup(st.cur) ? `<div class="warm">Warm-up ${plan.e.slice(0, st.cur + 1).filter((e) => e.b).length} of ${plan.e.filter((e) => e.b).length}</div>` : ''}${x.opt ? `<div class="swap">Instead of ${esc(opts[0].n)} · <button data-a="original">Go back</button></div>` : ''}${plan.e[st.cur].ad ? '<div class="swap">Added by you<span id="drop"> · <button data-a="drop">Remove</button></span></div>' : ''}
    <div class="name"><h1>${esc(o.n)}</h1><div class="sets"></div></div>
    <p class="goal">${esc(S.target(x.opt ? { ...o, s: S.wanted(plan, st, st.cur) } : o))}${o.h && !o.y ? ` <span class="last">· last time ${esc(S.past(o.h.at(-1), o.k).text)}</span>` : ''}</p>
    ${o.y ? `<p class="up">${esc(o.y)}</p>` : ''}</div>
  <div class="act"><div class="wheels"></div><button class="main" data-a="set"><span></span></button></div>
  <div class="more">${more.join('')}</div>`
  form = ''
  if (o.c) { app.querySelector('.stage').prepend(canvas); show(o.c) } else { wants = ''; player?.pause() }
  if (o.c && player) move()
  numbers()
}

/** The set chips and the wheels: redrawn alone, so the 3D plays on. */
function numbers() {
  const x = X(), o = O(), sets = S.doneSets(x), all = Math.max(S.wanted(plan, st, st.cur), sets.length + (sets.length < S.wanted(plan, st, st.cur) ? 1 : 0), x.more ? sets.length + 1 : 0)
  if (editing >= sets.length) editing = -1
  app.querySelector('.sets').innerHTML = Array.from({ length: all }, (_, i) => {
    const s = sets[i], on = editing === i || (editing < 0 && i === sets.length)
    return `<button data-set="${i}" class="${[s ? 'did' : '', on ? 'now' : ''].join(' ')}" ${s ? '' : 'disabled'} aria-label="Set ${i + 1}${s ? `: ${esc(S.setText(s, o.k))}, tap to correct it` : ''}">${s && !on ? '✓' : i + 1}</button>`
  }).join('')
  app.querySelector('.sets .now')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  const from = editing >= 0 ? sets[editing] : S.starting(o, sets)
  now = { kg: from.kg, val: from.val, ...(from.v == null ? {} : { v: from.v, g: from.g }) }
  const box = app.querySelector('.wheels'), run = running()
  box.className = 'wheels' + (now.v == null ? '' : run ? ' walk' : ' three')
  if (run) {
    box.innerHTML = '<div class="timer" role="timer"><b></b><small></small><div class="track"><i></i></div></div>'
    if (run.p) { [, now.v, now.g] = run.p.at(-1); speedWheels(box, o, () => { clearTimeout(late); late = setTimeout(changed, 900, Date.now()) }) }
    return press()
  }
  box.innerHTML = `${o.w == null ? '' : '<div></div>'}<div></div>`
  if (o.w != null) wheel(box.firstChild, { values: S.kgList(now.kg, o.u).map((v) => ({ value: v, text: S.num(v) })), value: now.kg ?? 0, label: 'Weight', unit: 'kg', onTick: buzz.tick, onChange: (v) => { now.kg = v } })
  const unit = { r: 'reps', s: 'sec', m: 'min' }[o.k]
  wheel(box.lastChild, { values: S.valList(o.k, now.val).map((v) => ({ value: v, text: S.num(v) })), value: now.val, label: unit, unit, onTick: buzz.tick, onChange: (v) => { now.val = v; if (o.k === 'm') press() } })
  if (now.v != null) speedWheels(box, o, press)
  press()
}

/** The treadmill's two: km/h, and the incline (0 alone until the coach's plan opens it; not shown while walking then). */
function speedWheels(box, o, after) {
  const one = (values, value, label, unit, onChange) => { const el = document.createElement('div'); box.append(el); wheel(el, { values: values.map((v) => ({ value: v, text: S.num(v) })), value, label, unit, onTick: buzz.tick, onChange }) }
  one(S.speedList(now.v, o.vx), now.v, 'Speed', 'km/h', (v) => { now.v = v; after() })
  if (o.gx || !running()) one(S.inclineList(now.g, o.gx), now.g, o.gx ? 'Incline' : 'Incline, stays 0 for now', 'incline', (v) => { now.g = v; after() })
}
let late = 0
/** A speed set while walking, once the wheel is still: from then on. */
function changed(at = Date.now()) {
  clearTimeout(late); late = 0
  if (!running()?.p) return
  st.run = S.changeRun(st.run, at, now.v, now.g); save()
}

function say(b, text, small = '') { const html = `${esc(text)}${small ? `<small>${esc(small)}</small>` : ''}`; if (b.dataset.says !== html) { b.dataset.says = html; b.firstChild.innerHTML = html } }
function press() {
  const b = app.querySelector('.main[data-a=set]')
  if (!b) return
  const x = X(), sets = S.doneSets(x), left = (st.rest - Date.now()) / 1000
  const run = running(), l = document.getElementById('later')
  for (const a of ['alt', 'skip']) { const other = app.querySelector(`.more [data-a=${a}]`); if (other) other.disabled = Boolean(run) }
  document.getElementById('did')?.toggleAttribute('hidden', Boolean(run) || editing >= 0)
  document.getElementById('drop')?.toggleAttribute('hidden', Boolean(run) || sets.length > 0)
  if (run) {
    const past = overtime(run), ran = S.ranMs(run, Date.now()), all = run.mins * 6e4, box = app.querySelector('.timer')
    box.classList.toggle('paused', !run.end); box.classList.toggle('past', past)
    box.children[0].textContent = clock(past ? ran / 1000 : Math.ceil((all - ran) / 1000))
    box.children[1].textContent = past ? `${run.end ? '' : 'paused · '}+${clock((ran - all) / 1000)} past ${S.num(run.mins)} min`
      : `${run.end ? 'left' : 'paused'} · ${clock(ran / 1000)} of ${S.num(run.mins)} min`
    box.querySelector('i').style.transform = `scaleX(${Math.min(1, ran / all)})`
    b.classList.remove('resting')
    // Past its minutes the big button ends it; it goes on until then.
    say(b, past ? 'Stop' : run.end ? 'Pause' : 'Go on', past ? `and log ${S.num(Math.max(1, Math.round(ran / 6e4)))} min` : '')
    l.textContent = past ? (run.end ? 'Pause' : 'Go on') : 'Stop here'; l.dataset.a = past ? 'pause' : 'stop'
    return
  }
  const n = sets.length + 1
  const resting = left > 0 && editing < 0
  b.classList.toggle('resting', resting)
  if (resting) b.style.setProperty('--left', Math.min(1, left / (st.restFor || 75)))
  if (editing >= 0) say(b, `Save set ${editing + 1}`)
  else if (resting) say(b, `Rest ${clock(Math.ceil(left))}`, 'tap when ready')
  else say(b, timed() ? 'Start' : `Set ${n} done`)
  // With a set in, the exercise can be ended here, short of the plan or past it.
  l.textContent = sets.length ? 'Finish it' : 'Later'
  l.dataset.a = sets.length ? 'enough' : 'later'
}

const state = (x, i) => {
  const o = O(i), sets = S.doneSets(x)
  if (st.run?.e === i) return [i + 1, 'now', `${st.run.end ? 'running' : 'paused'} · ${overtime(st.run) ? `${clock(S.ranMs(st.run, Date.now()) / 1000)}, past ${S.num(st.run.mins)} min` : `${clock(Math.ceil(S.leftOf(st.run, Date.now()) / 1000))} left`}`]
  if (x.skip) return ['–', '', `Skipped: ${x.skip}`]
  if (x.over) {
    const before = Object.entries(x.done).filter(([k, s]) => +k !== x.opt && s.length).map(([k, s]) => `${S.options(plan.e[i])[k].n}: ${s.map((y) => S.setText(y, plan.e[i].k)).join(', ')}`)
    return ['✓', 'done', [sets.map((s) => S.setText(s, o.k)).join(', '), x.feel, sets.some((s) => s.left) ? LEFT : '', ...before].filter(Boolean).join(' · ')]
  }
  return [i + 1, i === st.cur && st.start ? 'now' : '', (S.anySets(x) ? 'started · ' : '') + S.target(o) + (x.later ? ' · later' : '')]
}
const rows = () => `<ul class="list">${st.ex.map((x, i) => { const [mark, cls, text] = state(x, i); return `<li><button data-go="${i}"><span class="dot ${cls}">${mark}</span><span><b>${esc(O(i).n)}</b><small>${warmup(i) ? 'Warm-up · ' : plan.e[i].ad ? 'Added · ' : ''}<span${st.run?.e === i ? ' id="running"' : ''}>${esc(text)}</span></small></span></button></li>` }).join('')}</ul>`
const credit = '<p class="credit">3D exercises by <a href="https://github.com/cihataykas/talktofit-3d-exercises">Cihat Aykaş</a> and <a href="https://github.com/devteamdrew/gym3d">devteamdrew</a>, <a href="licenses.txt">MIT</a>. Not medical advice.</p>'

function list() {
  const d = S.dayKey(new Date())
  const open = st.ex.filter((x) => !S.closed(x)).length, on = st.start > 0
  const real = plan.e.filter((e) => !e.b).length, before = plan.e.length - real
  app.innerHTML = `<div class="scroll">${tabs()}${days()}<h1>${esc(plan.t)}</h1><p class="sub">${esc([plan.w, `${before ? 'warm-up + ' : ''}${real} exercise${real === 1 ? '' : 's'}`, on ? elapsed() : ''].filter(Boolean).join(' · '))}</p>
    ${plan.d && plan.d !== d && !on ? '<p class="tip">This plan is for another day. You can still do it: it’s logged on the day you do it.</p>' : ''}
    ${news()}${plan.m ? `<p class="tip">${esc(plan.m)}</p>` : ''}${rows()}${list_() ? '<button class="plus" data-a="add"><i>+</i>Add a workout</button>' : ''}${notes()}${credit}</div>
  <div class="foot"><button class="main" data-a="${open ? 'start' : 'end'}"><span>${open ? (on ? 'Carry on' : 'Start workout') : 'Finish'}</span></button>${on || S.used(st) ? `<div class="row">${open ? `<button data-a="end">${on ? 'Finish here' : 'Send notes only'}</button>` : ''}<button data-a="reset">${RESET()}</button></div>` : ''}</div>`
}

// ---- add a workout: from the list (a look at its 3D first), or typed
const list_ = () => week?.ex ?? plan?.ex
const WARN = { 1: 'Go easy', 2: 'Risky for your back now', 3: 'You said you can’t do this one', '-1': 'Not checked for your back' }
const trains = (c, most) => (catalog[c]?.m ?? []).slice(0, most).map(([m]) => MUSCLES[m] ?? m)
const all = () => A.items(list_(), catalog)
const muscles = (x) => (catalog[x.c]?.m ?? []).filter(([, s]) => s >= 0.5).map(([m]) => `${m} ${MUSCLES[m] ?? ''}`).join(' ')
let hits = []
function found() {
  hits = A.find(all(), looked, muscles)
  const row = (x, i) => `<li><button data-pick="${i}"><span><b>${esc(x.n)}</b><small>${esc([trains(x.c, 2).join(', '), x.times ? `done ${x.times}×` : '', x.liked > 0 ? 'you like it' : ''].filter(Boolean).join(' · ') || 'no 3D')}${x.light ? ` · <em class="l${x.light}">${WARN[x.light]}</em>` : ''}</small></span></button></li>`
  const mine = hits.filter((x) => x.times + 3 * x.liked > 0).length, cut = looked.trim() ? 0 : mine
  document.getElementById('found').innerHTML = !hits.length ? `<p class="tip">Nothing called “${esc(looked.trim())}”. Add it as a custom exercise.</p>`
    : (cut ? `<h2>Yours</h2><ul class="list">${hits.slice(0, cut).map(row).join('')}</ul><h2>All</h2>` : '') + `<ul class="list">${hits.slice(cut).map((x, i) => row(x, i + cut)).join('')}</ul>`
}
function add() {
  app.innerHTML = `<div class="find"><div><button data-a="plan">Back</button><h1>Add a workout</h1></div><input class="note" id="find" type="search" autocomplete="off" autocorrect="off" enterkeyhint="search" placeholder="Search: bicep curl, chest, treadmill" value="${esc(looked)}"></div>
    <div class="scroll"><button class="plus" data-a="own"><i>+</i>Custom exercise</button><div id="found"></div></div>`
  found(); app.querySelector('.scroll').scrollTop = top
}
function look() {
  const x = pick, e = A.make(x), h = e.h?.at(-1)
  app.innerHTML = `<div class="stage"><div class="bar"><button data-a="add">Back</button></div><div class="none">${x.c ? 'Loading…' : 'No animation for this one'}</div>${ways(x)}</div>
  <div class="head"><div class="name"><h1>${esc(x.n)}</h1></div><p class="goal">${esc(S.target(S.tread(e)))}${h ? ` <span class="last">· last time ${esc(S.past(h, e.k).text)}</span>` : ''}</p>
    ${x.light ? `<p class="warn l${x.light}">${WARN[x.light]}${x.why ? `: ${esc(x.why)}` : x.light < 0 ? `. ${esc(plan.c || 'Your coach')} hasn’t looked at this one yet.` : ''}</p>` : trains(x.c, 4).length ? `<p class="last">${esc(trains(x.c, 4).join(', '))}</p>` : ''}</div>
  <button class="main" data-a="take"><span>${x.light > 1 || x.light < 0 ? 'Add it anyway' : 'Add to workout'}</span></button>`
  form = ''
  if (x.c) { app.querySelector('.stage').prepend(canvas); show(x.c) } else { wants = ''; player?.pause() }
}
const KINDS = { r: ['Reps', 'reps', 12], s: ['Seconds', 'sec', 30], m: ['Minutes', 'min', 10] }
function type() {
  app.innerHTML = `<div class="scroll"><div class="find in"><div><button data-a="add">Back</button><h1>Custom exercise</h1></div></div>
    <input class="note" id="own-name" maxlength="70" autocomplete="off" placeholder="Name, for example: rope climb" value="${esc(own.n)}"><p id="own-warn"></p>
    <div class="tabs own">${Object.entries(KINDS).map(([k, [t]]) => `<button data-kind="${k}" class="${own.k === k ? 'on' : ''}" aria-pressed="${own.k === k}">${t}</button>`).join('')}</div>
    <div class="wheels own"></div><p class="sub">${own.k === 'm' ? 'It gets a Start button and a timer.' : 'You can change every set while you do it.'} It has no 3D, unless the name is in the list.</p></div>
  <div class="foot"><button class="main" data-a="made" ${own.n.trim() ? '' : 'disabled'}><span>Add to workout</span></button></div>`
  const box = app.querySelector('.wheels'), one = (values, value, unit, set) => { const el = document.createElement('div'); box.append(el); wheel(el, { values: values.map((v) => ({ value: v, text: S.num(v) })), value, label: unit, unit, onTick: buzz.tick, onChange: set }) }
  if (own.k !== 'm') one([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], own.s, 'sets', (v) => { own.s = v })
  one(S.valList(own.k, own.val), own.val, KINDS[own.k][1], (v) => { own.val = v })
  if (own.k !== 'm') one(S.kgList(own.kg), own.kg, 'kg', (v) => { own.kg = v })
  ownWarn()
}
function ownWarn() {
  const x = own.n.trim() ? A.known(own.n, all(), list_()) : null, p = document.getElementById('own-warn')
  p.className = x?.light > 0 ? `warn l${x.light}` : ''
  p.textContent = x?.light > 0 ? WARN[x.light] + (x.why ? `: ${x.why}` : '') : ''
}
/** In it goes, at the end; straight to it when he is already training. */
function took(e) {
  if (!e) return
  plan = A.put(plan, st, e); pick = own = null; looked = ''; top = 0
  tap('+', st.ex.length - 1); buzz.done()
  if (st.start) { st.cur = st.ex.length - 1; save(); return to('do') }
  save(); to('list'); app.querySelector('.plus')?.scrollIntoView({ block: 'center' })
}

const tabs = () => `<div class="tabs"><button data-a="plan" class="${view === 'body' ? '' : 'on'}">Workout</button><button data-a="body" class="${view === 'body' ? 'on' : ''}">My body</button></div>`

// ---- my body: the last 5 days on one figure, the latest the reddest
const POSE = 'neck-rotations'
function lately() {
  const own = week ? [...new Set([day, S.dayKey(new Date()), ...left()])].map((d) => (d === day && st ? { plan, s: st } : mine(d))).filter(Boolean) : st ? [{ plan, s: st }] : []
  return B.trained(B.merge(B.open(week ? week.mu : plan?.mu), own.flatMap(({ plan, s }) => B.done(plan, s))), catalog)
}
function body() {
  const all = lately(), now = new Date(), shade = (l) => `--red:${Math.round(l * 94)}%`
  const rest = Object.keys(MUSCLES).filter((m) => !all.some((x) => x.name === m))
  app.innerHTML = `<div class="scroll">${tabs()}<div class="stage whole"><div class="none">Loading…</div><p class="touched"></p>
      <div class="key">${B.BANDS.map(([, l], i) => `<span><i style="${shade(l)}"></i>${i === 0 ? 'Today' : i === 1 ? 'Yest.' : esc(B.when(i, now).slice(0, 3))}</span>`).join('')}</div></div>
    ${all.length ? `<ul class="list muscles">${all.map((x) => `<li><button data-muscle="${esc(x.name)}"><i style="${shade(x.level)}"></i><span><b>${esc(MUSCLES[x.name] ?? x.name)}<em>${esc(B.when(x.ago, now))}</em></b><small>${esc(x.did.map(B.said).join(' · '))}${x.also.length ? esc(` · before that ${x.also.map((d) => B.when(d, now)).join(', ')}`) : ''}</small></span></button></li>`).join('')}</ul>`
      : '<p class="tip">Nothing in the last 5 days yet. What you do shows up here at once.</p>'}
    ${all.length && rest.length ? `<p class="sub unused">Not in the last 5 days: ${esc(rest.map((m) => MUSCLES[m].toLowerCase()).join(', '))}.</p>` : ''}</div>`
  app.querySelector('.stage').prepend(canvas)
  stand(Object.fromEntries(all.map((x) => [x.name, x.level])))
}
async function stand(levels) {
  wants = 'body'
  const box = app.querySelector('.stage .none')
  try {
    const p = await getPlayer()
    if (wants !== 'body') return
    p.margins(14, 40)
    if (await p.body(POSE, 'male', levels) && wants === 'body') { box?.remove(); touch(lit) }
  } catch (e) { if (e?.name !== 'AbortError' && wants === 'body' && box) box.textContent = 'The figure didn’t load. The list below works without it.' }
}
/** A muscle tapped on the figure or in the list: green, with what trained it. */
function touch(name) {
  if (view !== 'body') return
  lit = name
  player?.light(name)
  for (const b of app.querySelectorAll('[data-muscle]')) b.classList.toggle('on', b.dataset.muscle === name)
  const x = name && lately().find((y) => y.name === name)
  app.querySelector('.touched').innerHTML = name ? `<b>${esc(MUSCLES[name] ?? name)}</b> ${esc(x ? `${B.when(x.ago)} · ${x.did.map(B.said).join(' · ')}` : 'not in the last 5 days')}` : ''
}
/** The names in his words. */
const MUSCLES = { Chest: 'Chest', 'Front Delts': 'Front shoulders', 'Side Delts': 'Side shoulders', 'Rear Delts': 'Rear shoulders', Biceps: 'Biceps', Triceps: 'Triceps', Forearms: 'Forearms', Lats: 'Lats', 'Upper Back': 'Upper back', Traps: 'Traps', 'Lower Back': 'Lower back',
  Core: 'Abs', Obliques: 'Side abs', 'Hip Flexors': 'Hip flexors', Glutes: 'Glutes', Abductors: 'Outer hips', Adductors: 'Inner thighs', Quads: 'Quads', Hamstrings: 'Hamstrings', Calves: 'Calves', Tibialis: 'Shins', Neck: 'Neck' }

/** What he did beside the plan, or anything else to say: any number of notes, each with its time. */
function notes() {
  const all = st.notes ?? [], who = esc(plan.c || 'your coach')
  return `<div class="notes"><h2>Notes for ${who}</h2>${all.length ? `<ul>${all.map(([t, text], i) => `<li><small>${S.hour(t)}</small><span>${esc(text)}</span><button data-drop="${i}" aria-label="Remove this note">✕</button></li>`).join('')}</ul>` : ''}
    <div class="say"><textarea class="note" id="day-note" rows="2" maxlength="${S.NOTE_MAX}" placeholder="Did something extra? For example: cat cow, 2 × 10">${esc(st.draft)}</textarea><button data-a="note">Add</button></div></div>`
}
/** What is still in the box when he leaves it counts too. */
function keepDraft() { const got = S.addNote(st, st.draft, Date.now()); if (got) { tap('n'); st.draft = ''; save() } return got }

function end() {
  const who = esc(plan.c || 'your coach'), open = st.ex.filter((x) => !S.closed(x)).length
  const sets = st.ex.reduce((n, x) => n + Object.values(x.done).reduce((m, s) => m + s.length, 0), 0)
  const auto = post(), waits = auto && st.final && !st.sent
  app.innerHTML = `<div class="scroll">${days()}<h1>${st.sent ? (week && !st.auto ? 'Copied' : `Sent to ${who}`) : waits ? 'Saved, waiting for signal' : open ? 'Finish here?' : 'All done'}</h1><p class="sub">${sets} set${sets === 1 ? '' : 's'} in ${elapsed()}${open ? ` · ${open} not done` : ''}</p>${rows()}
    ${waits ? `<p class="tip">It goes to ${who} by itself as soon as there is a signal and this page is open.</p>` : ''}${week && inbox() && !auto ? `<p class="tip">This page can’t send at the moment. Copy your results and paste them in ${who}’s chat.</p>` : ''}
    ${week && st.sent && !st.auto ? `<p class="tip">Paste it in ${who}’s chat, if you haven’t yet. It waits there for up to a day if ${who} is offline.</p>` : ''}${notes()}</div>
  <div class="foot"><button class="main" data-a="send" ${S.used(st) ? '' : 'disabled'}><span>${auto ? (st.sent ? 'Send again' : waits ? 'Try now' : `Send to ${who}`) : week ? (st.sent ? 'Copy again' : 'Copy my results') : st.sent ? 'Send again' : `Send to ${who}`}</span></button>
  <div class="row"><button data-a="list">Back</button>${auto ? '<button data-a="paste">Copy instead</button>' : ''}${st.start ? `<button data-a="reset">${RESET()}</button>` : ''}</div></div>`
}

// ---- results go to the coach by themselves (send.js), from the fixed link only
let refused = false
const inbox = () => week?.s
const post = () => (inbox() && !refused ? inbox() : null)
const outKey = (id) => 'o-' + id.replace(/[^\w-]/g, '_')
const outbox = (id) => { try { return JSON.parse(localStorage.getItem(outKey(id))) ?? {} } catch { return {} } }
const keep = (id, box) => { try { localStorage.setItem(outKey(id), JSON.stringify(box)) } catch { /* private mode */ } }
let line = Promise.resolve()
/** One after the other: each is a small file of its own. */
const deliver = (one) => (line = line.then(() => hand(one)).catch(() => 'later'))
async function hand({ plan, s, final, gone }) {
  const to = post(); if (!to) return 'no'
  const res = gone ? { v: 1, i: plan.i, x: [], gone: 1 } : { ...S.result(plan, s, Date.now()), ...(final ? {} : { part: 1 }) }
  const { f, l, ...same } = res, sig = JSON.stringify(same), box = outbox(plan.i)
  if (box.sig === sig) return 'ok'
  const how = await put(to, await seal(S.pack(res, 12000), S.weekLink(location.hash).key))
  if (how === 'no') refused = true
  if (how === 'ok') { keep(plan.i, { sig, at: Date.now() }); if (!gone) try { localStorage.removeItem('x-' + outKey(plan.i)) } catch { /* private mode */ } }
  return how
}
/** After every exercise and every note: so nothing is lost if he forgets to finish. */
async function tell() {
  if (!post() || !S.used(st) || st.sent) return
  const mine = st, how = await deliver({ plan, s: st, final: Boolean(st.final) })
  if (how === 'ok' && mine.final && !mine.sent) { mine.sent = Date.now(); mine.auto = 1; if (mine === st) { buzz.done(); save(); if (view === 'end') draw() } }
  if (how === 'no' && mine === st && view === 'end') draw()
}
/** What didn't get out: earlier days too. */
async function retry() {
  if (!post() || !navigator.onLine) return
  await tell()
  for (const d of left()) {
    const own = d === day ? null : mine(d)
    if (!own || own.s.sent || Date.now() - own.s.at > 6 * 864e5) continue
    if (await deliver({ plan: own.plan, s: own.s, final: Boolean(own.s.final) }) === 'ok' && own.s.final) { own.s.sent = Date.now(); own.s.auto = 1; try { localStorage.setItem('w-' + own.plan.i.replace(/[^\w-]/g, '_'), JSON.stringify(own.s)) } catch { /* private mode */ } document.querySelector(`[data-day="${d}"]`)?.replaceChildren('✓ ' + named(d)) }
  }
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k?.startsWith('x-') && await deliver({ plan: { i: localStorage.getItem(k) }, gone: 1 }) === 'ok') { localStorage.removeItem(k); i = -1 }
  }
}
addEventListener('online', retry)
setInterval(retry, 45e3)

const RESET = () => (week ? 'Reset this day' : 'Reset workout')
function wipe() {
  const who = esc(plan.c || 'your coach'), sets = st.ex.reduce((n, x) => n + Object.values(x.done).reduce((m, s) => m + s.length, 0), 0)
  return `<h2>${week ? `Reset ${esc(day === S.dayKey(new Date()) ? 'today' : named(day))}?` : 'Reset this workout?'}</h2>
    <p>This clears ${sets ? `the ${sets} set${sets === 1 ? '' : 's'} and everything else` : 'everything'} you entered here and starts it fresh. It can’t be undone.${st.sent ? ` If ${who} already has these results, they stay logged there: tell ${who} if it was only a try.` : ''}</p>
    <button class="main wipe" data-a="wipe"><span>${RESET()}</span></button><button class="quiet" data-a="shut">Keep it</button>`
}

function past() {
  const o = O(), h = (o.h ?? []).toReversed()
  return `<h2>${esc(o.n)}</h2>${o.y || o.j ? `<p class="tip">${esc(o.y || o.j)}</p>` : ''}
    ${h.length ? `<ul class="list past">${h.map((s) => S.past(s, o.k)).map((s) => `<li><span class="day">${esc(s.date)}</span><b>${esc(s.text)}${s.more ? `<small>${esc(s.more)}</small>` : ''}</b><span class="feel ${s.feel}">${s.feel ? s.feel[0].toUpperCase() + s.feel.slice(1) : ''}</span></li>`).join('')}</ul>`
      : '<p class="sub">No sessions yet. This will be the first.</p>'}
    <button class="quiet" data-a="shut">Close</button>`
}

function overlay() {
  document.querySelector('.veil')?.remove()
  if (!sheet) return
  const x = X(), v = document.createElement('div')
  v.className = 'veil'
  v.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${sheet === 'feel' ? `<h2>How was it?</h2><div class="feels">
      ${[['easy', 'Easy', '5 or more left in me'], ['right', 'Right', '3–4 left'], ['hard', 'Hard', '1–2 left'], ['failed', 'Failed', 'couldn’t finish the reps']].map(([f, name, more]) => `<button class="${f}${x.feel === f ? ' on' : ''}" data-feel="${f}" aria-pressed="${x.feel === f}">${name}<small>${more}</small></button>`).join('')}</div>
      <input class="note" id="x-note" maxlength="140" placeholder="Note (optional)" value="${esc(x.note)}"><button class="main" data-a="saved" ${x.feel ? '' : 'disabled'}><span>${last() ? 'Save and finish' : 'Save and next'}</span></button><div class="row" style="padding-inline:0"><button data-a="more">One more set</button><button data-a="shut">Back</button></div>`
    : sheet === 'history' ? past()
    : sheet === 'reset' ? wipe()
    : sheet === 'full' ? `<h2>That’s ${A.MOST} added</h2><p>Finish or remove one of them first. Anything more goes in the notes.</p><button class="quiet" data-a="shut">Close</button>`
    : sheet === 'skip' ? `<h2>Skip ${esc(O().n)}?</h2><div class="why">${S.REASONS.map((r) => `<button data-why="${r}" class="${why === r ? 'on' : ''}" aria-pressed="${why === r}">${r}</button>`).join('')}</div><input class="note" id="x-note" maxlength="140" placeholder="Note (optional)" value="${esc(x.note)}"><button class="main" data-a="skipped" ${why ? '' : 'disabled'}><span>Skip it</span></button><button class="quiet" data-a="shut">Don’t skip</button>`
    : `<h2>${copied ? 'Copied' : 'Copy your results'}</h2><p>${week ? '' : 'This page isn’t open inside Telegram, so it can’t send them itself. '}${copied ? 'Now paste it' : 'Copy this and paste it'} in ${esc(plan.c || 'your coach')}’s chat, all of it, as one message.</p><textarea class="note" readonly>${esc(sheet.slice(5))}</textarea><button class="main" data-a="copy"><span>${copied ? 'Copy again' : 'Copy'}</span></button><button class="quiet" data-a="shut">Close</button>`}</div>`
  document.body.append(v)
}

let drawn = ''
function draw() {
  const at = drawn === view ? app.querySelector('.scroll')?.scrollTop ?? 0 : 0
  if (view === 'do') exercise(); else if (view === 'pick') look(); else { wants = ''; player?.pause(); if (view === 'body') body(); else if (view === 'add') add(); else if (view === 'own') type(); else if (view === 'end') end(); else if (view === 'rest') rest(); else list(); app.querySelector('.days .on')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }
  if (at) app.querySelector('.scroll')?.scrollTo(0, at)
  drawn = view
  overlay()
}
const to = (v) => { view = v; sheet = ''; editing = -1; draw() }
const last = () => { const i = S.nextOpen(st, st.cur); return i < 0 || i === st.cur }
function next() {
  tell()
  const i = S.nextOpen(st, st.cur)
  if (i < 0) return to('end')
  st.cur = i; st.ex[i].later = false
  save(); to('do')
}

// ---- what each tap does
const act = {
  list: () => to('list'), end: () => { if (st.run) finish(); keepDraft(); to('end') },
  note() { if (keepDraft()) { st.sent = 0; save(); draw(); tell() } }, shut: () => { sheet = ''; overlay() },
  start() {
    if (!st.start) { st.start = Date.now(); tap('s'); try { tg?.enableClosingConfirmation?.() } catch { /* older app */ } }
    if (S.closed(X())) return next()
    save(); awake(); to('do')
  },
  set() {
    const x = X(), o = O(), sets = (x.done[x.opt] ??= [])
    if (editing >= 0) { const s = sets[editing]; if (s.v !== now.v || s.val !== now.val || s.g !== now.g) delete s.p; delete s.left; Object.assign(s, now); tap('c', st.cur, editing + 1); editing = -1; save(); return numbers() }
    if (running()) return overtime(st.run) ? finish() : act.pause()
    if (timed()) {
      if (st.run) finish()                       // one at a time: the other is logged as far as it came
      st.run = S.startRun(st.cur, x.opt, now.val, Date.now(), now.v, now.g); st.rest = 0; x.skip = ''; x.over = false
      tap('g', st.cur, now.val); buzz.done(); save(); pose(''); return numbers()
    }
    if (st.rest > Date.now()) { st.rest = 0; save(); return press() }
    act.did()
  },
  pause() {
    if (late) changed()
    const run = st.run
    st.run = run.end ? S.pauseRun(run, Date.now()) : S.goOn(run, Date.now())
    tap(run.end ? 'p' : 'r', st.cur); buzz.tap(); save(); move(); press()
  },
  /** One set in, as the wheels say. */
  did() {
    if (st.run && st.run.e !== st.cur) finish()  // he has moved on: the timer he left ends here
    const x = X(), o = O(), sets = (x.done[x.opt] ??= [])
    sets.push({ ...now, t: Date.now() }); x.more = false; x.skip = ''; x.over = false
    buzz.done()
    const last = sets.length >= S.wanted(plan, st, st.cur)
    st.restFor = o.r ?? 75
    st.rest = o.k === 'm' || warmup(st.cur) ? 0 : Date.now() + st.restFor * 1000
    save()
    if (last) return act.enough()
    numbers()
  },
  more() { X().more = true; sheet = ''; save(); numbers(); overlay() },
  alt() { const x = X(); x.opt = S.nextOption(plan.e[st.cur], x.opt); swapped() },
  original() { X().opt = 0; swapped() },
  stop() { finish(); },
  enough() {
    if (warmup(st.cur)) { X().over = true; return next() }     // a warm-up: straight on
    numbers(); sheet = 'feel'; overlay()
  },
  /** How it felt is chosen first, then a note if he likes; only this closes the exercise. */
  saved() { if (!X().feel) return; Object.assign(X(), { over: true, skip: '' }); tap('f', st.cur); buzz.tap(); next() },
  skipped() { if (!why) return; Object.assign(X(), { skip: why, over: false }); tap('k', st.cur); st.rest = 0; buzz.tap(); next() },
  add() {
    if ((st.ad?.length ?? 0) >= A.MOST) { sheet = 'full'; return overlay() }
    to('add')
  },
  own() { top = 0; own = { n: looked.trim().slice(0, 70), k: 'r', s: 3, val: 12, kg: 0 }; to('own') },
  take() { took(A.make(pick)) }, made() { took(A.custom(own, all())) },
  drop() { plan = A.drop(plan, st, st.cur); save(); to('list') },
  plan: () => { lit = ''; looked = ''; top = 0; to(st ? 'list' : 'rest') }, body: () => to('body'),
  later() { X().later = true; tap('l', st.cur); save(); next() },
  history() { sheet = 'history'; overlay() },
  skip() { why = X().skip; sheet = 'skip'; overlay() },
  slow() { slow = !slow; if (player) player.speed = slow ? 0.5 : 1; app.querySelector('.slow').textContent = slow ? '½×' : '1×' },
  async send() {
    if (st.run) finish()
    keepDraft()
    if (post()) { st.final = Date.now(); st.sent = 0; save(); draw(); return tell() }
    await act.paste()
  },
  async paste() {
    const res = S.result(plan, st, Date.now())
    if (!week && inside && tg.sendData) { st.sent = Date.now(); save(); try { tg.sendData(S.pack(res)); return } catch { /* not opened from the button */ } }
    sheet = 'copy ' + await S.packCopy(res); copied = false; overlay()
    await act.copy()
  },
  /** Only a copy that worked counts as sent: else the page still says what to do. */
  async copy() {
    const t = document.querySelector('.sheet textarea')
    try { await navigator.clipboard.writeText(t.value) } catch { t.focus(); t.select(); try { if (!document.execCommand('copy')) return } catch { return } }
    copied = true; st.sent = Date.now(); st.auto = 0; buzz.done(); save(); draw()
  },
  reload() { got = 0; again(true) },
  reset() { sheet = 'reset'; overlay() },
  /** The day as if never opened: an empty one is saved over it, also in Telegram's own copy. */
  wipe() {
    // What went out by itself and isn't logged yet must not be logged.
    if (inbox() && outbox(plan.i).sig) { try { localStorage.setItem('x-' + outKey(plan.i), plan.i) } catch { /* private mode */ } retry() }
    plan = A.without(plan); st = S.fresh(plan); save(); buzz.done()
    try { lock?.release() } catch { /* let go already */ }
    lock = null
    if (!week) { try { tg?.disableClosingConfirmation?.() } catch { /* older app */ } return to('list') }
    try { localStorage.removeItem('d-' + day) } catch { /* private mode */ }
    openDay(day < S.dayKey(new Date()) ? today() : day).then(() => again(true))   // with the coach's latest plan for it
  },
}
function swapped() { const x = X(); x.feel = ''; x.over = false; x.skip = ''; x.more = false; st.rest = 0; editing = -1; tap('a', st.cur, x.opt); buzz.tap(); save(); draw() }

/** He stopped the timer (or forgot it, or went on to something else): its minutes go in as a set. */
function finish() {
  if (late) changed()
  const run = st.run, got = S.ranFor(run, Date.now()), x = st.ex[run.e], here = view === 'do' && st.cur === run.e
  st.run = null
  tap(got?.left ? 'z' : 'x', run.e)
  if (got) {
    (x.done[run.o] ??= []).push({ kg: null, ...got, from: run.from })
    buzz.done(); x.more = false; x.skip = ''
    if (warmup(run.e)) x.over = true
  }
  save()
  if (!here) return view === 'list' ? draw() : undefined
  move()
  if (got && S.doneSets(x).length >= S.wanted(plan, st, run.e)) return act.enough()
  numbers()
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) { if (e.target.classList.contains('veil') && sheet !== 'feel') act.shut(); return }
  const d = b.dataset
  if (d.a) act[d.a]()
  else if (d.day) openDay(d.day)
  else if (d.go) { st.cur = +d.go; if (!st.start) return act.start(); st.ex[st.cur].later = false; save(); to('do') }
  else if (d.drop) { st.notes.splice(+d.drop, 1); st.sent = 0; save(); draw() }
  else if (d.pick) { top = app.querySelector('.scroll').scrollTop; pick = hits[+d.pick]; to('pick') }
  else if (d.kind) { own.k = d.kind; own.val = KINDS[d.kind][2]; type() }
  else if (d.set) { editing = editing === +d.set ? -1 : +d.set; numbers() }
  else if (d.feel || d.why) {
    if (d.feel) { X().feel = d.feel; save() } else why = d.why
    for (const o of b.parentNode.children) { o.classList.toggle('on', o === b); o.setAttribute('aria-pressed', o === b) }
    document.querySelector('.sheet .main').disabled = false; buzz.tick()
  }
  else if (d.muscle) { touch(d.muscle === lit ? '' : d.muscle); if (lit) app.querySelector('.scroll').scrollTo({ top: 0, behavior: 'smooth' }) }
  else if (d.do || d.form !== undefined) { const what = d.do ? 'do ' + d.do : d.form; pose(what === form ? '' : what) }
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'x-note') { X().note = e.target.value; tap('n', st.cur); save() }
  if (e.target.id === 'find') { looked = e.target.value; found(); app.querySelector('.scroll').scrollTop = 0 }
  if (e.target.id === 'own-name') { own.n = e.target.value; app.querySelector('.main').disabled = !own.n.trim(); ownWarn() }
  if (e.target.id === 'day-note') { st.draft = e.target.value; save() }
})
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList?.contains('note')) e.target.blur(); if (e.key === 'Escape' && sheet && sheet !== 'feel') act.shut() })

let lock = null
async function awake() { try { lock = await navigator.wakeLock?.request('screen') } catch { lock = null } }
document.addEventListener('visibilitychange', () => { if (document.hidden) return void tell(); retry(); if (st?.start && !st.sent) awake(); again() })

let was = false
setInterval(() => {
  if (!st) return
  const t = document.getElementById('time')
  if (t) t.textContent = elapsed()
  const resting = st.rest > Date.now()
  if (was && !resting && st.rest) { buzz.done(); st.rest = 0; save() }
  was = resting
  if (st.run && S.forgotten(st.run, Date.now())) return finish()
  if (st.run?.end && overtime(st.run) && !st.run.rang) { st.run.rang = 1; buzz.done(); save() }
  if (view === 'do') press()
  const row = st.run && document.getElementById('running')
  if (row) row.textContent = state(st.ex[st.run.e], st.run.e)[2]
}, 250)

/** The list of animations and the things to do. */
async function learn() {
  const get = (name) => fetch(`data/${name}.json`, { cache: 'no-cache' }).then((r) => r.json()).catch(() => ({}))
  ;[catalog, cues] = await Promise.all([get('catalog'), get('cues')])
  if (['do', 'body', 'add', 'pick'].includes(view)) draw()
}

async function begin() {
  dress(); fit()
  if (inside) {
    for (const f of ['ready', 'expand', 'disableVerticalSwipes']) try { tg[f]?.() } catch { /* older app */ }
    for (const [e, f] of [['themeChanged', dress], ['viewportChanged', fit], ['safeAreaChanged', fit], ['contentSafeAreaChanged', fit]]) tg.onEvent(e, f)
  }
  addEventListener('hashchange', () => location.reload())
  const at = S.weekLink(location.hash)
  if (at) {
    week = await loadWeek(at)
    if (!week) {
      app.innerHTML = `<div class="scroll"><h1>The plan didn’t load</h1><p class="sub">No connection, or this link is incomplete. Check the signal and try again.</p><button class="main" onclick="location.reload()"><span>Try again</span></button></div>`
      return
    }
    try { for (const k of Object.keys(localStorage)) if (/^d-\d/.test(k) && Date.now() - S.dayDate(k.slice(2)) > 14 * 864e5) localStorage.removeItem(k) } catch { /* private mode */ }
    learn()
    return openDay(today())
  }
  try { plan = location.hash.startsWith('#demo') ? DEMO : await S.readPlan(location.hash) } catch { plan = null }
  if (!plan) {
    app.innerHTML = `<div class="scroll"><h1>No workout here yet</h1><p class="sub">Open it with the Start workout button in your coach’s chat.</p><p><a href="#demo">See an example</a></p>${credit}</div>`
    return
  }
  st = (await saved()) ?? S.fresh(plan)
  if (st.start && !st.sent) try { tg?.enableClosingConfirmation?.() } catch { /* older app */ }
  view = st.sent ? 'end' : st.start && st.ex.some((x) => !S.closed(x)) && !S.closed(X()) ? 'do' : 'list'
  learn().then(warm)
  draw()
}
begin()
