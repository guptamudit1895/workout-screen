"""Makes a new exercise from a description in plain data (JSON, never code).

  make.py make <spec.json> <out folder>    builds the clip there and draws pictures.png
  make.py add <spec.json> <out folder>     puts that clip into the page
  make.py find <words>                     existing exercises with these words in their name
  make.py about <id>                       an existing exercise as a description

Everything it prints is JSON. The words of a pose are explained at the top of flow.py, own/*.json are examples.
"""
import json, os, re, subprocess, sys, tempfile, threading, time
from pathlib import Path
import numpy as np
import build as B, check, lib, mistakes as W, flow
from body import V, X, Y, Z, unit
from flow import SIDED, ONE, REP, LOWER, rep, skin_part
from gear import BAND, DARK, PAD, FRAME, STRAP, WOOD, BLUE
from sets.r_cardio import gait, cycle, on_deck, WALK, WALKM, WB
from sets.s_machines import on_treadmill
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
KNOWN = {e['id']: e for e in lib.ALL}
SIGN = {'L': -1, 'R': 1}
TIMES = dict(rep=REP, lower=LOWER, hold=lib.HOLD, alternate=lib.ALT, slow=[(0, 0), (.06, 0), (.36, 1), (.66, 1), (.94, 0), (1, 0)])
MODES = dict(root='bal balx high fix pin rest', at='', leg='plant follow fk', arm='fk ik bar hang mix flat', af='c w', lf='w', hand='sh w hip', palm=bool, soft=bool, ball=bool, stepping=bool, on=list, axes=list, barf='press w')

# ---- equipment, by name. x: out to the side (L, the right hand of the body, is -x), y: up, z: forward, in metres of a 1.82 m body
def point(g, a, d=(0, 1, 1)): return V(*a.get('at', d)) * V(1, g.S, 1)
def hands(a): return a.get('hands', 'LR')
def post(g, p, arm=0):
    s = 1 if p[2] >= 0 else -1; w = p + (V(.05 * np.sign(p[0]), 0, 0) if abs(p[0]) > abs(p[2]) else V(0, 0, .05 * s))
    g.beam([w[0], 0, w[2]], [w[0], max(1.2, p[1] + .12), w[2]], .07); g.box([w[0], .02, w[2]], [.5, .04, .5])
def band(g, a):
    to = a.get('to', 'post')
    if to == 'hands': g.wrap(lambda i: g.grip('L', i), lambda i: g.grip('R', i), Z); [g.handle(k, .045, BAND) for k in 'LR']
    elif to == 'knees': g.loop('thigh', a.get('down', .86))
    elif to == 'ankles': g.loop('shin', a.get('down', .86))
    elif to == 'feet':
        for k in hands(a): g.stretch(g.underfoot(k), lambda i, k=k: g.grip(k, i), .022); g.handle(k, .045, BAND)
    elif to == 'knee':      # around the back of one knee, to a post
        p = point(g, a); post(g, p); k = a.get('leg', 'L'); back = lambda i: g.limb(k, .02, -.075, i)
        for s in (-1, 1): g.stretch(p, lambda i, s=s: back(i) + V(s * .07, 0, .02), .03)
        g.stretch(lambda i: back(i) - V(.075, 0, 0), lambda i: back(i) + V(.075, 0, 0), .05)
    elif to == 'head':      # around the forehead, to a post
        p = point(g, a); post(g, p); j = g.J.index('head'); M = g.M[0][j]; q = (skin_part(g.b, ('head',), 1).pose(g.M[0]) - M[:, 3]) @ M[:, :3]; q = q[abs(q[:, 1] - q[:, 1].max() + .075 * g.S) < .012]; c = (q.min(0) + q.max(0)) / 2
        d = q - c; at = np.arctan2(d[:, 0], d[:, 2]); far = np.hypot(d[:, 0], d[:, 2]); T = np.linspace(-np.pi, np.pi, 21); R = [far[abs((at - t + np.pi) % (2 * np.pi) - np.pi) < .25].max() + .004 for t in T]; ring = [c + V(r * np.sin(t), 0, r * np.cos(t)) for t, r in zip(T, R)]; r = np.mean(R)
        for u, v in zip(ring, ring[1:]): g.stretch(lambda i, u=u: g.bone('head', u, i), lambda i, v=v: g.bone('head', v, i), .034)
        def side(s):
            def f(i): o = g.bone('head', c, i); u = unit((p - o) * V(1, 0, 1)); return o + unit(u + s * .9 * np.cross(Y, u)) * r
            return f
        for s_ in (-1, 1): g.stretch(p, side(s_), .022)
    else:
        p = point(g, a); post(g, p)
        for k in hands(a): g.stretch(p + V(SIGN[k] * .02, 0, 0), lambda i, k=k: g.grip(k, i), .022); g.handle(k, .045, BAND)
def cable(g, a):
    p = point(g, a); side = abs(p[0]) > abs(p[2]); t = g.side_tower(p[0], p[1], p[2]) if side else g.tower(p[2], p[1], p[0], back=1 if p[2] > 0 else -1); grip = a.get('grip', 'handle')
    if grip == 'bar': g.bar(a.get('wide', .07)); g.cable(t, g.mid)
    elif grip == 'rope': g.cable(t, g.rope(t))
    elif grip == 'cuff': g.cable(t, g.cuff(a.get('leg', 'L')))
    elif grip == 'both': g.rod(lambda i: g.mid(i) + unit(t - g.mid(i)) * .07, lambda i: g.mid(i) - unit(t - g.mid(i)) * .10, .0135, 0x4A4F57); g.cable(t, lambda i: g.mid(i) + unit(t - g.mid(i)) * .06)
    else: g.cable(t, g.d_handle(hands(a)[0], t))
def wall(g, a):
    part = a.get('touch', ['chest', 'pelvis']); q = g.skin(tuple(part)); back = a.get('side', 'back') == 'back'; z = q[:, 2].min() + .006 - .03 if back else q[:, 2].max() - .004 + .03; g.box([0, 1.1, z], [1.9, 2.2, .06], 0xDDE3E6, .01)
def door(g, a):      # the forearms lie on the near side of the frame
    q = g.skin(('fore1L', 'fore2L')); z = np.sort(q[:, 2])[-len(q) // 50] + .066; x = abs(q[:, 0]).mean() - .05
    for s in (-1, 1): g.box([s * (x + .05), 1.08, z], [.10, 2.16, .14], 0xDDE3E6, .01)
    g.box([0, 2.20, z], [2 * x + .20, .10, .14], 0xDDE3E6, .01)
def seat(g, a): c = g.seat((a.get('wide', .36), a.get('long', .38), .07)); g.post(c)
def ball(g, a):      # a big ball between the back and a wall, rolling half as far as the back goes
    r = a.get('size', .30); w = g.over(lambda i: g.at('waist', i)); y0 = w[0][1]; z = g.skin(('pelvis', 'chest'))[:, 2].min() + .035 - r; c = lambda i: V(0, y0 + (g.at('waist', i)[1] - y0) * .6, z)
    g.move(2, 2 * r, 2 * r, BLUE, lambda i: c(i) - V(0, r, 0), lambda i: c(i) + V(0, r, 0)); g.box([0, 1.1, z - r - .03], [1.9, 2.2, .06], 0xDDE3E6, .01)
def roller(g, a):
    r = .072; f = a.get('down', .8); c = lambda i: (g.limb('L', f, 0, i) + g.limb('R', f, 0, i)) / 2; z0 = c(0)[2]; m = lambda i: V(0, r + .012, z0 + (c(i)[2] - z0) / 2); g.rod(lambda i: m(i) - V(.22, 0, 0), lambda i: m(i) + V(.22, 0, 0), r, DARK)
def stick(g, a): g.bar(a.get('wide', .16), .0125, WOOD)
def box(g, a): g.box(point(g, a), a.get('size', [.4, .3, .4]), WOOD if a.get('wood') else FRAME)
GEAR = dict(band=band, cable=cable, wall=wall, door=door, seat=seat, ball=ball, roller=roller, stick=stick, box=box, mat=lambda g, a: g.mat(a.get('from', -.75), a.get('to', .8), a.get('wide', .62)), bench=lambda g, a: g.bench(rack=False))

# ---- common mistakes: a ready one by name, or a change to the pose
READY = dict(shrug=W.shrug, arch=W.arch, slouch=W.slouch, neck=W.neck, swing=W.swing, back=W.back, knees=W.knees, heels=W.heels, tip=W.tip)
VIEWS, REGIONS = ('side', 'front', 'high', 'home'), tuple(B.SPOTS)
def wrong(m):
    if isinstance(m, str): m = {'ready': m}
    if m.get('ready') == 'rushing': return W.TEMPO
    if m.get('ready'):
        if m['ready'] not in READY: raise ValueError(f'ready mistakes: rushing {" ".join(READY)}')
        r = READY[m['ready']](); return (r[0], str(m['label']) if re.fullmatch(r"[A-Za-z][A-Za-z ,'/()-]{3,47}", str(m.get('label', ''))) else r[1], *r[2:])
    if m['region'] not in REGIONS or m['view'] not in VIEWS: raise ValueError(f'a mistake needs region {REGIONS} and view {VIEWS}')
    label = str(m['label']).strip()
    if not re.fullmatch(r"[A-Za-z][A-Za-z ,'/()-]{3,47}", label): raise ValueError('the label of a mistake is 4 to 48 letters')
    if 'half' in m: return W.half(label, m['region'], float(m['half']), m['view'])
    ch = [f(m.get('end', 1), m.get('start', 0), **pose(m[n])) for n, f in (('add', W.add), ('put', W.put)) if m.get(n)]
    if not ch: raise ValueError(f'the mistake "{label}" changes nothing: give half, add or put')
    return W.M(lib.slug(m.get('id', label))[:18].strip('-'), label, m['region'], m['view'], *ch)

def pose(k):
    out = {}
    for n, v in (k or {}).items():
        known = SIDED.get(n, SIDED.get(n[:-1]) if n[-1:] in 'LR' else None)
        if known is None: known = ONE.get(n, (0, 0, 0) if n in ('hd', 'hdL', 'hdR') else None)
        if known is None: raise ValueError(f'"{n}" is not a word of a pose. Known: {" ".join([*SIDED, *ONE, "hd"])}')
        v = tuple(float(x) for x in v) if isinstance(v, (list, tuple)) else float(v)
        if isinstance(v, tuple) != isinstance(known, tuple) or isinstance(v, tuple) and len(v) != len(known): raise ValueError(f'"{n}" takes {len(known) if isinstance(known, tuple) else "one"} number(s)')
        if not np.all(np.abs(v) <= 400): raise ValueError(f'"{n}" is out of range')
        out[n] = v
    return out
def over(old, new):
    """New words win, also over the left and right of the old ones."""
    return {**{k: v for k, v in old.items() if not (k[:-1] in new and k[-1] in 'LR' and k not in new)}, **new}

def exercise(d):
    """The description as an exercise of the builder."""
    for _ in range(4):                    # like one of own/: its description, with these words over it
        like = d.get('like'); f = B.ROOT / 'motions/own' / f'{lib.slug(str(like))}.json'
        if not like or like in KNOWN: break
        if not f.exists(): raise ValueError(f'no exercise {like} to start from')
        p = json.loads(f.read_text()); k, old = d.get('keys') or [], p.get('keys') or []
        d = {**p, **d, 'like': p.get('like'), 'base': over(p.get('base') or {}, d.get('base') or {}), 'keys': [over(a, b) for a, b in zip(old, k)] if k and len(k) == len(old) else k or old}
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ,.&'/()-]{2,59}", str(d['name']).strip()) or len(json.dumps(d)) > 9000: raise ValueError('the name has up to 60 letters, the description up to 9000')
    if len(d.get('keys', [])) > 16 or len(d.get('gear', [])) > 6 or not 1 <= float(d.get('seconds') or 3) <= 12: raise ValueError('up to 16 keys, 6 pieces of gear, 1 to 12 seconds')
    name = str(d['name']).strip(); id_ = lib.slug(d.get('id') or name); n = len(lib.ALL)
    if d.get('gait'):
        if float(d.get('slope') or 0): raise ValueError('a treadmill walk is flat here; the page has the Incline Treadmill Walk')
        if d['gait'] == 'treadmill': on_deck(name, 1.10, 0, WALKM, **{**WALK, 'lean': 3}); on_treadmill(lib.ALL[-1])
        else: cycle(name, WALKM, gait(**{**WALK, 'lean': 2}), 1.10, base=WB, rig='palm')
        e = lib.ALL.pop(); e['set'] = 'r_cardio'
    else:
        old = KNOWN[d['like']] if d.get('like') else None; s = old['spec'] if old else {}; keys = [pose(k) for k in d.get('keys', [])]; base = over(s.get('base', {}), pose(d.get('base')))
        if old and (not keys or len(keys) == len(s['keys'])): keys = [over(a, b) for a, b in zip(s['keys'], keys or [{}] * len(s['keys']))]
        if len(keys) < 2: raise ValueError('a movement needs at least two key poses')
        modes = dict(s.get('modes', {})); mine = d.get('modes', {})
        for k, v in mine.items():
            kind = MODES.get(k, MODES.get(k[:-1]) if k[-1] in 'LR' else None)
            if kind is None or isinstance(kind, str) and kind and v not in kind.split(): raise ValueError(f'mode {k}={v}: known are {MODES}')
            modes[k] = tuple(v) if isinstance(v, list) else v
        for g in d.get('gear', []):
            if g.get('type') not in GEAR: raise ValueError(f'gear {g.get("type")}: known are {" ".join(GEAR)}')
        gear = (lambda g: [GEAR[a['type']](g, a) for a in d['gear']]) if d.get('gear') else None
        if old and old['gear'] and (gear is None and 'gear' not in d or d.get('keep_gear')): mine_, theirs = gear, old['gear']; gear = (lambda g: (theirs(g), mine_(g))) if mine_ else theirs
        elif modes.get('root') == 'sit': raise ValueError(f'{d["like"]} sits on its machine: leave gear out, set keep_gear, or give modes.root and hip')
        if modes.get('root') != 'sit': [modes.pop(k, None) for k in ('sit', 'press', 'own', 'piece', 'still')]; modes = {k: v for k, v in modes.items() if k != 'hold' or 'on' in (modes.get('arm'), modes.get('armL'), modes.get('armR'))}
        held = d.get('held', None if 'held' in d or not old or not old['prop'] else dict(what=old['prop'], hands=old['held'])); prop = held and held['what']
        if prop and prop not in lib.HELD: raise ValueError(f'held {prop}: known are {" ".join(lib.HELD)}')
        t = d.get('times'); t = TIMES[t] if isinstance(t, str) else [tuple(x) if isinstance(x, list) else x for x in t] if t else s.get('times') or REP
        rig = d.get('rig') or (old and old['rig']) or ('grip' if prop else 'palm')
        lib.ex(name, d.get('muscles') or ' '.join(f'{next(k for k, v in lib.SHORT.items() if v == m)}{x:g}' for m, x in old['muscles']), keys, float(d.get('seconds') or (old and old['seconds']) or 3.2), t, base, rig, tuple(d.get('camera') or (old and old['camera']) or (.9, .24, 1)), prop=prop, held=(held.get('hands') if held.get('hands') in ('L', 'R', 'LR') else None) if held else None, gear=gear, bar=old['bar'] if old and prop == old['prop'] else (0, 0, 0), flow=bool(d.get('flow', s.get('flow', False))), **modes)
        e = lib.ALL.pop(); e['set'] = 'own'
        if old and not d.get('wrong'): e['like'] = {**e, 'set': old['set'], 'id': old['id']}
    e['id'] = id_
    e['wrong'] = [wrong(m) for m in d['wrong']] if d.get('wrong') else _of(e.pop('like', e)) if d.get('like') or d.get('gait') else []
    if not e['wrong']: raise ValueError('give two or three common mistakes in "wrong"')
    seen = set(); e['wrong'] = [m for m in e['wrong'] if not (m[0] in seen or seen.add(m[0]))][:4]
    if len(lib.ALL) != n: raise RuntimeError('the list of exercises changed')
    return e
_of = W.of
W.of = lambda e: e['wrong'] if 'wrong' in e else _of(e)

def make(d, out):
    """Builds one clip into `out`/data. -> what the page's catalogue needs, and the builder's notes."""
    out = Path(out); [(out / 'data' / f).mkdir(parents=True, exist_ok=True) for f in ('clips', 'equipment')]; e = exercise(d); real = B.ROOT / 'data/equipment'
    if e['prop'] and not (real / f"{e['prop']}.bin").exists(): lib.HELD[e['prop']]().save(out / 'data/equipment', e['prop'])
    B.DATA = out / 'data'; lib.ALL.append(e)
    try: line = B.build((len(lib.ALL) - 1, 'male'))
    finally: lib.ALL.pop()
    if line.startswith('FAIL'): raise ValueError('the builder could not solve it: ' + line.strip().splitlines()[-1][:300])
    words = line.split(' acc ')[1].split(None, 1)
    deep = 1000 * check.underfoot(out / 'data/clips' / f"{e['id']}-male.bin"); words = [words[0], f"{words[1] if len(words) > 1 else ''} SUNK {deep:.0f}"] if deep > 15 else words
    return dict(id=e['id'], name=e['name'], entry=dict(m=[[m, s] for m, s in e['muscles']], x=[[m[0], m[2], m[1]] for m in e['wrong']], o=1), notes=words[1].strip() if len(words) > 1 else '')

def add(r, spec, out):
    """Puts a finished clip into the page: its file, the equipment it shows, its line in the catalogue, its description. -> the files"""
    out, real, id_ = Path(out) / 'data', B.ROOT / 'docs/data', r['id']; cat = json.loads((real / 'catalog.json').read_text())
    if id_ in cat and not cat[id_].get('o'): raise ValueError(f'{id_} is one of the exercises that came with the page')
    clip = out / 'clips' / f'{id_}-male.bin'; h = header(clip); files = [Path('docs/data/clips') / clip.name]; (B.ROOT / files[0]).write_bytes(clip.read_bytes())
    for n in {h.get('prop'), h.get('stationary')} - {None}:
        for ext in ('.bin', '.json'):
            f, to = out / 'equipment' / (n + ext), real / 'equipment' / (n + ext)
            if f.exists() and not to.exists(): to.write_bytes(f.read_bytes()); files.append(to.relative_to(B.ROOT))
    for n in {n for n in [h.get('prop'), h.get('stationary'), *h.get('rigid', []), *(p[0] for p in h.get('pieces', []))] if n}:
        if not (real / 'equipment' / (n + '.bin')).exists(): raise ValueError(f'the page has no equipment file {n}')
    cat[id_] = r['entry']; (real / 'catalog.json').write_text(json.dumps(cat, separators=(',', ':'), ensure_ascii=False)); own = B.ROOT / 'motions/own' / f'{id_}.json'; own.write_text(json.dumps(spec, separators=(',', ':'), ensure_ascii=False) + '\n')
    return [str(f) for f in [*files, Path('docs/data/catalog.json'), own.relative_to(B.ROOT)]]
def header(clip):
    raw = Path(clip).read_bytes(); n = int.from_bytes(raw[4:8], 'little'); return json.loads(raw[8:n])

def pictures(ids, out, file, wide=200, high=220, across=8):
    """The good form at four moments and every mistake, one row for each exercise."""
    from functools import partial
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
    out, root = Path(out), B.ROOT; Path(file).unlink(missing_ok=True)      # an old picture must not pass for the new one
    class H(SimpleHTTPRequestHandler):
        def translate_path(self, path):
            p = path.split('?')[0].lstrip('/')
            if '..' in p: return str(root / 'none')
            if p == 'look.html': return str(root / 'motions/look.html')
            return str(out / p) if (out / p).is_file() else str(root / 'docs' / p)
        def log_message(self, *a): pass
    s = ThreadingHTTPServer(('127.0.0.1', 0), H); threading.Thread(target=s.serve_forever, daemon=True).start()
    try:
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t:
            p = subprocess.Popen([CHROME, '--headless=new', '--user-data-dir=' + t, '--no-first-run', '--hide-scrollbars', '--use-angle=metal', '--enable-unsafe-swiftshader', f'--window-size={wide * across},{high * -(-8 // across) * len(ids)}', '--virtual-time-budget=60000', '--timeout=60000', '--screenshot=' + str(file), f'http://127.0.0.1:{s.server_port}/look.html?ids={",".join(ids)}&w={wide}&h={high}'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            end, size = time.time() + 75, -1
            while time.time() < end and p.poll() is None:      # Chrome may stay after the picture is there
                time.sleep(.25); now = os.path.getsize(file) if os.path.exists(file) else -1
                if now > 0 and now == size: break
                size = now
            p.kill(); p.wait()
    finally: s.shutdown()
    return os.path.exists(file)

def plain(i):
    """An exercise in the words of a description, to start another one from."""
    f = B.ROOT / 'motions/own' / f'{i}.json'
    if f.exists(): return json.loads(f.read_text())
    e = KNOWN[i]; s = e['spec']; short = {v: k for k, v in lib.SHORT.items()}
    def r(o):
        if isinstance(o, dict): return {k: r(v) for k, v in o.items() if v is not None}
        if isinstance(o, (list, tuple, np.ndarray)): return [r(v) for v in o]
        return round(float(o), 3) if isinstance(o, (float, np.floating)) else o
    modes = {k: r(v) for k, v in s['modes'].items() if k in MODES or k[:-1] in MODES or k == 'root'}; d = dict(id=i, name=e['name'], muscles=' '.join(f'{short[m]}{x:g}' for m, x in e['muscles']), seconds=e['seconds'], camera=r(e['camera']), rig=e['rig'], base=r(s['base']), keys=r(s['keys']), times=r(s['times']), modes=modes)
    if e['prop']: d['held'] = dict(what=e['prop'], hands=e['held']) if e['held'] else dict(what=e['prop'])
    if s.get('flow'): d['flow'] = True
    d['wrong'] = [m[1] for m in _of(e)]; d['note'] = ('it comes with its own machine or equipment: use "like" and leave gear out to keep it' if e['gear'] else 'no equipment besides what it holds'); return d
def find(words):
    """The existing exercises whose names share the most with these words."""
    w = {x.rstrip('s') for x in re.split(r'[^a-z0-9]+', words.lower()) if len(x) > 1} - {'with', 'and', 'the', 'machine', 'on'}; own = [p.stem for p in (B.ROOT / 'motions/own').glob('*.json')]
    hit = sorted(((len(w & {x.rstrip('s') for x in i.split('-')}), -len(i), i) for i in [*KNOWN, *own]), reverse=True); return [i for n, _, i in hit[:8] if n]

if __name__ == '__main__':
    what, *a = sys.argv[1:]
    try:
        if what == 'find': r = {w: find(w) for w in a}
        elif what == 'about': r = [plain(i) if i in KNOWN or (B.ROOT / 'motions/own' / f'{lib.slug(i)}.json').exists() else dict(error=f'no exercise {i}') for i in a]
        else:
            spec, out = json.loads(Path(a[0]).read_text()), Path(a[1]); f = out / 'result.json'
            if what == 'make':
                f.unlink(missing_ok=True); r = make(spec, out); png = out / 'pictures.png'; r['pictures'] = str(png) if pictures([r['id']], out, png, 380, 390, 4) else ''; f.write_text(json.dumps(r))
            elif what == 'add': r = dict(files=add(json.loads(f.read_text()), spec, out))
            else: raise ValueError('make, add, find or about')
    except Exception as e: r = dict(error=f'{type(e).__name__}: {e}'[:600])
    print(json.dumps(r, ensure_ascii=False))
