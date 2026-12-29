// A made-up session, to look at the page without a coach: open it at #demo.
export const DEMO = { v: 1, i: 'demo', t: 'Example: upper body', w: 'Floor 1', c: 'your coach', e: [
  { n: 'Treadmill walk', c: 'treadmill-walk', b: 1, k: 'm', s: 1, lo: 5, v: 4, g: 0, q: 'Flat and easy, stand tall.' },
  { n: 'Band pull-apart', c: 'band-pull-apart', b: 1, k: 'r', s: 1, lo: 12, q: 'Light band. Shoulders low, squeeze the shoulder blades.' },
  { n: 'Serratus wall slide', c: 'serratus-wall-slide', b: 1, k: 'r', s: 1, lo: 8, q: 'Forearms on the wall, reach up and slightly forward.' },
  { n: 'Chest press machine', c: 'machine-chest-press', b: 1, k: 'r', s: 1, lo: 10, w: 7.5, u: 2.5, q: 'Light: only rehearse the movement.' },
  { n: 'Chest press machine', c: 'machine-chest-press', k: 'r', s: 2, lo: 12, hi: 15, w: 15, r: 75, u: 2.5, q: 'Back and head on the pad, feet flat.',
    a: [{ n: 'Cable chest press', c: 'cable-chest-press', w: 5, q: 'Stand tall, ribs down.' }, { n: 'Dumbbell bench press', c: 'dumbbell-bench-press', w: 5, q: 'Feet flat, no arch.' }, { n: 'Svend press', c: 'svend-press', w: 5, q: 'Squeeze the plate, arms at chest height.' }] },
  { n: 'Lat pulldown', c: 'wide-grip-lat-pulldown', k: 'r', s: 2, lo: 12, hi: 15, w: 25, r: 75, q: 'Sit tall, bar to the upper chest.',
    a: [{ n: 'Straight-arm pulldown', c: 'straight-arm-lat-pulldown', w: 10, q: 'Arms long, hips still.' }] },
  { n: 'Dumbbell bicep curl', c: 'dumbbell-curl', k: 'r', s: 3, lo: 12, hi: 15, w: 5, r: 60, u: [2.5, 5, 7.5, 10, 15], up: [1, 7.5, 8, 10], y: 'Up from 5 kg: easy 3 times in a row', q: 'Elbows still, lower slowly.',
    h: [[20775, 'h', 5, [10, 8, 8]], [20778, 'h', 5, [10, 10, 9]], [20782, 'r', 5, [12, 11, 10]], [20785, 'r', 5, [12, 12, 11]], [20789, 'r', 5, [13, 12, 12]], [20792, 'e', 5, [14, 13, 13]], [20796, 'e', 5, [15, 14, 13]], [20799, 'e', 5, [15, 15, 14]]],
    a: [{ n: 'Cable curl', c: 'cable-bar-curl', w: 10, u: 2 }] },
  { n: 'Treadmill walk', c: 'treadmill-walk', k: 'm', s: 1, lo: 12, v: 4.5, g: 0, y: 'Up from 10 min: easy 3 times in a row', q: 'Stand tall, hands off the rails.',
    h: [[20780, 'r', 0, [10], [[4.2, 0]], 98], [20785, 'r', 0, [10], [[4.5, 0]], 104], [20790, 'e', 0, [10], [[4.5, 0]], 102], [20794, 'e', 0, [10], [[4.5, 0]], 101], [20798, 'e', 0, [10], [[4.5, 0]], 99]] },
  { n: 'Dead bug', c: 'dead-bug', k: 'r', s: 2, lo: 6, p: 1, r: 45, q: 'Low back gently on the floor.' }] }
DEMO.ex = { g: [[2.5, 5, 7.5, 10, 15], 2], x: [['Dumbbell bicep curl', 'dumbbell-curl', 0, 0, '', 8, 1], ['Cable curl', 'cable-bar-curl', 0, 1, '', 2, 0], ['Leg press', 'machine-leg-press', 1, 1, 'moderate: keep the hips down', 1, 0], ['Barbell deadlift', 1, 2, 1, 'high: heavy hinge', 0, 0], ['Front plank', 'front-plank-on-elbows', 0, -1, '', 0, 0]], no: ['Rope climb'],
  p: { 0: { k: 'r', s: 3, lo: 12, hi: 15, w: 5, r: 60, u: [2.5, 5, 7.5, 10, 15], h: DEMO.e[6].h } } }
const ago = (n) => Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5) - n
DEMO.mu = [[ago(1), 0, 'romanian-deadlift', 'Romanian deadlift', 'r', 3, 'r'], [ago(1), 0, 'machine-leg-extension', 'Leg extension', 'r', 3, 'h'], [ago(2), 0, 'cable-bar-curl', 'Cable curl', 'r', 3, 'r'],
  [ago(3), 0, 'dead-bug', 'Dead bug', 'r', 3, 'e'], [ago(4), 0, 'wide-grip-lat-pulldown', 'Lat pulldown', 'r', 4, 'h']]
