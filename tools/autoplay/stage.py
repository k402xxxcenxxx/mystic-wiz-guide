"""Record the full state of a battle on the emulator, before and after every action.

  python stage.py snap RUN [--quick] [--note TEXT]    read the screen now and add it to the run
  python stage.py act RUN ACTION [--quick]            state before, do the action, state after. ACTION is one of
        answer N [--at S]    genre button N (1-4: top-left, top-right, bottom-left, bottom-right), answered S seconds after the options show
        ss N [1|2]           spirit N uses its skill (2 = second stage when both can be used)
        target N             all aim at enemy N (left to right), a double tap
  python stage.py auto RUN TURNS [--attr 水] [--at S]  that many turns in a row with quick states, on a button of that attribute if there is one
  python stage.py result RUN                          on the result screen: score, hits of the last turn, learn from 問答手冊
  python stage.py see [RUN] [--quick]                  read the screen and print it as a table with warnings; --quick = without the spirits' windows
  python stage.py show RUN                            what changed from state to state
  python stage.py start RUN [K]                       state K (default last) as JSON for sim/cli.js --start
  python stage.py icon RUN/FILE.png NAME              name a status icon the tool did not know

A state holds: battle no., quest figures (answers, average answer time, EXCELLENT, missions), special mode (知識驅動 gauge),
field effects, chain, the four genre buttons, every enemy (name, attribute, race, HP bar, turns to its attack, statuses) and
every spirit (HP, ATK, statuses, skill charge). Pictures of every panel are kept next to states.jsonl as proof.
With 'after' states comes the damage log of the turn (who hit whom, type, attribute, value; checked against the game's total).
Must be on the genre-select screen. --quick skips spirits, the menu and the damage log (~10 s instead of ~22 s per state).
Compare a run with the simulator: node sim/tools/stage-check.js RUN. Offline test: python test_stage.py"""
import base64, json, math, os, re, sys, time
from itertools import combinations
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageOps
import battle_state, device, quiz
from battle_state import ATTR_OF, SPIRIT_X, SPIRIT_Y, _colors

HERE = os.path.dirname(os.path.abspath(__file__))
RUNS = os.path.join(HERE, 'data', 'stages')
ICONS = os.path.join(HERE, 'stage-icons.json')
GENRE = [(258, 1092), (655, 1092), (258, 1352), (655, 1352)]
FIELD, MENU, CHAIN = (195, 1572), (65, 1572), (640, 70)
if device.PHONE: GENRE, FIELD, MENU, CHAIN = [(251, 1113), (652, 1113), (251, 1377), (652, 1377)], (188, 1583), (58, 1583), (640, 10)  # measured in ReReChord3 5-1
BAR_W = 224
LOG, LOG_CLOSE, LOG_TITLE, LOG_END = ((194, 1195), (450, 1366), 53, 1240) if device.PHONE else ((194, 1248), (450, 1415), 125, 1290)  # 傷害LOG in the menu; its 關閉, row of its title, last row that is whole
SMALL = 1.65  # with up to five enemies on screen everything of an enemy is smaller by this
ICON_LIMIT = 28  # the same icon differs by <= 25, two different ones by >= 38

# ---- the battle field --------------------------------------------------------------------------------------
_T = np.asarray(Image.open(os.path.join(HERE, 'stage-orb.png')).convert('RGB')).astype(np.float32)
_y, _x = np.mgrid[-26:26, -30:30]  # ring of the orb without the digit, the label above it and the HP bar beside it
_M = (np.hypot(_x, _y) < 25) & ~((abs(_x + 1) < 13) & (abs(_y + 4) < 17)) & (_y > -12) & ~((_x > 15) & (_y < 8))

def orbs(im):
    """[(x, y, scale)]: centres of the enemies' attack-turn orbs, whatever the number and layout of enemies; scale = 1, or SMALL in the layout for five."""
    return _orbs(im, 150, 660, 1, 22) or _orbs(im, 60, 660, SMALL, 28)

def _orbs(im, y0, y1, s, limit):
    """Masked template search by FFT. Real orbs differ from the template by <= 15 per pixel, everything else by >= 31 (74 screens, 2026-12-25); small ones by <= 23.2, everything else by >= 34 (6 screens)."""
    c = im.convert('RGB').crop((0, y0, im.width, y1)); c = c.resize((round(c.width * s), round(c.height * s)), Image.BICUBIC) if s != 1 else c
    a = np.asarray(c).astype(np.float32); sh = a.shape[:2]; F = np.fft.rfft2; inv = np.fft.irfft2
    K = np.conj(F(_M.astype(np.float32), sh)); d = 0
    for c in range(3):
        d = d + (_T[..., c] ** 2 * _M).sum() - 2 * inv(F(a[..., c]) * np.conj(F(_T[..., c] * _M, sh)), sh) + inv(F(a[..., c] ** 2) * K, sh)
    d = np.sqrt(np.maximum(d, 0) / (3 * _M.sum()))[:sh[0] - 52, :sh[1] - 60]; out = []
    while len(out) < 8:
        y, x = np.unravel_index(d.argmin(), d.shape)
        if d[y, x] > limit: break
        out.append((round((int(x) + 30) / s), round((int(y) + 26) / s) + y0, s)); d[max(0, y - 30):y + 30, max(0, x - 60):x + 60] = 999
    return sorted(out, key=lambda o: (o[0], o[1]))

def hp_ratio(im, orb):
    """Filled part of the bar right of the orb, any colour (it turns red when low); the empty part is nearly black."""
    x, y, s = orb; dx, dy, w = (31, -1, BAR_W) if s == 1 else (23, 10, 155); a = np.asarray(im.convert('RGB'))[y + dy:y + dy + 4, x + dx:x + dx + w].astype(int)
    on = ((a.max(axis=2) > 140) & (a.max(axis=2) - a.min(axis=2) > 90)).mean(axis=0) > 0.5
    return round(float(on.sum()) / w, 3)

def body(orb):
    """A spot on the enemy's picture that no other enemy covers. In the back row of the small layout the bar is above the picture."""
    x, y, s = orb; return (x + 110, y - 190) if s == 1 else (x + 85, y + 80 if y < 400 else y - 110)

DIGITS = [(d, quiz.pictures(p)[0]) for d, p in json.load(open(os.path.join(HERE, 'stage-digits.json')))]  # cut from the game: chain and attack-turn digits
_f = ImageFont.truetype(r'C:\Windows\Fonts\segoeuib.ttf', 40)
for _c in '0123456789/+-':
    _i = Image.new('L', (80, 80)); ImageDraw.Draw(_i).text((15, 10), _c, font=_f, fill=255); DIGITS.append((_c, np.asarray(_i.crop(_i.getbbox())).astype(float)))

def blobs(mask):
    """Connected pieces of a mask, left to right; pieces above one another belong to one character."""
    left = mask.copy(); out = []
    while left.any():
        im = Image.fromarray(left.astype('uint8') * 255).copy()  # a picture made from an array is read-only: floodfill would silently do nothing
        y, x = np.argwhere(left)[0]; ImageDraw.floodfill(im, (int(x), int(y)), 100); g = np.asarray(im) == 100; left &= ~g; xs = np.flatnonzero(g.any(axis=0)); x0, x1 = int(xs[0]), int(xs[-1]) + 1
        k = next((o for o in out if min(x1, o[1]) - max(x0, o[0]) > 0.5 * min(x1 - x0, o[1] - o[0])), None)
        if k: k[0], k[1], k[2] = min(k[0], x0), max(k[1], x1), k[2] | g
        else: out.append([x0, x1, g])
    return [g[:, x0:x1] for x0, x1, g in sorted(out, key=lambda o: o[0])]

def number(mask, least=0.4):
    """Digits in a mask, left to right -> text ('' = none). Windows OCR cannot read one or two lone digits."""
    text = ''
    for g in blobs(mask):
        ys = np.flatnonzero(g.any(axis=1)); g = g[ys[0]:ys[-1] + 1] * 255.0
        if (g > 0).sum() < 25: continue
        v, d = max((quiz._similar(p, [g])[0], d) for d, p in DIGITS)
        if v >= least: text += d
    return text

def turn_mask(im, orb):
    """The digit on the orb: white, or red for a 1. Everything else on the orb is greener than it is red."""
    x, y, s = orb; c = im.convert('RGB').crop((x - 16, y - 20, x + 15, y + 14) if s == 1 else (round(x - 16 / s), round(y - 20 / s), round(x + 15 / s), round(y + 14 / s)))
    c = np.asarray(c.resize((31, 34), Image.BICUBIC)).astype(int)
    m = (c[..., 0] > 150) & (c[..., 0] >= c[..., 1] - 6); blank = np.flatnonzero(m[:12].sum(axis=1) == 0)
    m[:max(blank[-1] + 1 if len(blank) else 0, 5 if s > 1 else 0)] = False  # the 攻擊回合 (TURN) label above
    return m

def attack_turns(im, found): return [int(t) if (t := number(turn_mask(im, o))).isdigit() else None for o in found]

def chain(im):
    x, y = CHAIN; a = np.asarray(im.convert('RGB')).astype(int)[y:y + 80, x:x + 125]; r, g, b = a[..., 0], a[..., 1], a[..., 2]
    t = number((g > 150) & (b < 110) & (r > 90) & (g >= r - 10)); return int(t) if t.isdigit() else 0

def attrs_of(px):
    """Attribute orb pixels -> '水' or '水/光' (left half main, right half sub)."""
    h, w = px.shape[:2]; r = min(h, w) // 2 - 6; cy, cx = h // 2, w // 2
    side = [{k: v for k, v in _colors(px[cy - r:cy + r, x0:x1]).items() if k in ATTR_OF} for x0, x1 in ((cx - r, cx - 2), (cx + 2, cx + r))]
    top = [max(s, key=s.get) if s else None for s in side]; white = [sum(s.values()) and s.get('W', 0) / sum(s.values()) for s in side]
    # every orb has white highlights: call it 光 only when nearly all of that half is white
    top = [max((k for k in s if k != 'W'), key=s.get, default='W') if t == 'W' and w < 0.85 else t for t, s, w in zip(top, side, white)]
    return '/'.join(dict.fromkeys(ATTR_OF[t] for t in top if t)) or None

NAMES = ['動漫遊戲', '生活常識', '文科', '理科', '計算', '演藝', '國語', '體育', '時事', '英語', '特殊']

def genres(frames, run_dir, tag):
    """The four buttons. Each one fades between its genre name and its bonuses every 0.8 s, hence several pictures:
    take the clearest one, and the clearest of those that look different from it."""
    out = []; clear = lambda c: np.asarray(c.convert('L')).std()
    for i, (x, y) in enumerate(GENRE):
        b = dict(attr=button_attr(frames, x, y), genre=None, bonus=[]); red = np.asarray(frames[0].crop((x + 20, y + 50, x + 40, y + 88)).convert('RGB')).astype(int).mean(axis=(0, 1)); strip = red[0] > 60 and red[0] > red[1] * 3
        if strip: b['type'] = read_text(ImageOps.invert(frames[0].crop((x - 4, y + 52, x + 180, y + 90)).convert('L')), (2, 3, 4), lambda t: t) or '?'  # a dark red strip names the kind of question
        cs = sorted((f.crop((x - 14, y - 98, x + 188, y + (46 if strip else 66))) for f in frames), key=clear, reverse=True); px = [np.asarray(c.convert('L')).astype(int) for c in cs]
        far = [abs(p - px[0]).mean() for p in px]; k = max(range(len(cs)), key=lambda k: far[k] * clear(cs[k])); other = cs[k] if far[k] > 12 else None
        for c in (cs[0], other):
            if c is None: continue
            known = lambda t: next((n for n in NAMES if sum(k in t for k in n) >= max(2, len(n) - 1)), None)
            name = read_text(c, (2, 3, 4), known) or read_text(c.crop((0, 36, c.width, 116)), (2, 3, 4), known)
            if name:
                b['genre'] = name; o = np.asarray(frames[0].crop((x - 148, y - 50, x - 48, y + 50)).convert('RGB')).max(axis=2)
                if (o < 90).mean() > 0.03: b.update(type='大結晶', attr='火/水/雷/光/闇')  # a picture instead of an attribute orb: the question of the big crystal, all colours
                continue
            a = np.asarray(c.convert('RGB')).astype(int)
            for x0, y0, x1, y1 in bonus_icons(a):
                ic = c.crop((x0, y0, x1, y1)); name = icon_name(ic)
                if not name: f = f'{tag}_b{i + 1}_icon{len(b["bonus"]) + 1}.png'; ic.save(os.path.join(run_dir, f)); name = f
                n = a[y0 - 2:y1 + 6, x1:]; b['bonus'].append((name + ' ' + number(n[..., 0] - n[..., 2] > 75, 0.2)).strip())
        out.append(b)
    return out

def bonus_icons(a):
    """Boxes of the bonus icons in a button picture, top to bottom: the coloured things in its icon column (1 large or 2 small)."""
    on = (a.max(axis=2) - a.min(axis=2) > 70) | (a.max(axis=2) < 110); e = np.flatnonzero(np.diff(np.r_[0, (on[:, 44:108].sum(axis=1) > 5).astype(int), 0])); rows = []
    for p, q in zip(e[::2], e[1::2]):
        if rows and p - rows[-1][1] < 4: rows[-1][1] = q
        else: rows.append([p, q])
    out = []
    for p, q in rows:
        if q - p <= 40 or (a[p:q, 30:122].max(axis=2) - a[p:q, 30:122].min(axis=2) > 70).mean() < 0.12: continue  # lettering is dark, not coloured
        xs = np.flatnonzero(on[p:q, 30:122].sum(axis=0) > 4) + 30; out.append((int(xs[0]) - 2, int(p) - 2, min(int(xs[-1]) + 3, int(xs[0]) + int(q - p) + 8), int(q) + 2))
    return out

def read_text(c, scales, ok):
    """OCR at one size after the other until ok(text) gives something: Windows OCR drops short texts at some sizes."""
    for k in scales:
        if v := ok(''.join(l['text'] for l in device.ocr([c.resize((c.width * k, c.height * k))])[0]).replace(' ', '')): return v

_BAND_DEG = range(100, 260, 2)
_BAND = [(r * math.cos(math.radians(t)) - 98, r * math.sin(math.radians(t))) for r in (range(88, 93) if device.PHONE else range(86, 91)) for t in _BAND_DEG]

def main_only(found, p, x, y):
    """Some events draw the buttons a few points aside: then the band touches the white rim of the orb, which looks like 光. Both halves of the orb and the rest of the band in one colour = that colour alone."""
    half = {max(h, key=h.get) for a in (-172, -112) if (h := {k: v for k, v in _colors(p[y - 40:y + 40, x + a:x + a + 42]).items() if k in ATTR_OF})}; return [k for k in found if k != 'W'] if half == set(found) - {'W'} else found

def button_attr(frames, x, y):
    """Attribute(s) of a genre button from the plain coloured band around the left of its orb (the orb itself is drawn in several colours).
    With two attributes the colours wander along the band, hence all pictures; the left half of the orb is the main one."""
    P = [np.asarray(f.convert('RGB')) for f in frames]; c = _colors(np.array([p[int(y + dy), int(x + dx)] for p in P for dx, dy in _BAND])); n = sum(c.values())
    main = _colors(P[0][y - 40:y + 40, x - 172:x - 130]); found = [k for k, v in c.items() if v > n * 0.03 and k in ATTR_OF]
    top = np.median(P[0][max(0, y - 104):max(0, y - 88), x + 30:x + 170].reshape(-1, 3), axis=0)  # the dark red 爆擊率 strip: only on questions of two colours (+20) and ALL (+40)
    if len(found) > 1 and 'W' in found: found = main_only(found, P[0], x, y)
    if len(found) > 1 or c.get('G', 0) > n * 0.03 or top[0] > 50 and top[0] > top[1] * 2.5:  # where two colours meet the band shows a third one: the halves of the orb tell which two
        half = [max(h, key=h.get) for a in (-172, -112) if (h := {k: v for k, v in _colors(P[0][y - 40:y + 40, x + a:x + a + 42]).items() if k in ATTR_OF})]
        if [max(h, key=h.get, default=None) for h in (_colors(P[0][y - 40:y + 40, x + a:x + a + 42]) for a in (-172, -112))] == ['G', 'G']: return '火/水/雷/光/闇'  # the green ALL orb
        if len(set(half)) < 2 or c.get('G', 0) > n * 0.03 and set(half) != {'B', 'Y'}: return '火/水/雷/光/闇'  # an ALL question: rainbow band, one-coloured orb (no attribute is green)
        found = half
    return '/'.join(ATTR_OF[k] for k in sorted(found, key=lambda k: -main.get(k, 0))) or None

# ---- panels ------------------------------------------------------------------------------------------------
def dialog(im):
    """(top, bottom) of the open window (its gold frame lines) or None."""
    rows = gold(im) if dimmed(im) else []; return (rows[0], rows[-1]) if rows and rows[-1] - rows[0] > 200 else None

def gold(im):
    """Rows with a gold line across the screen: the upper and lower edges of windows."""
    a = np.asarray(im.convert('RGB')).astype(int)[:, 60:840]
    return np.flatnonzero(((a[..., 0] > 200) & (a[..., 1] > 110) & (a[..., 2] < 110)).mean(axis=1) > 0.6).tolist()

def talk(im):
    """Middle row of the box in which somebody explains the battle (above it, sometimes with a picture window below); a tap turns its page. None = no such box."""
    r = gold(im) if dimmed(im) else []; low = [y for y in r if 200 < y - r[0] < 280]; return (r[0] + low[0]) // 2 if low and r[0] < 150 and r[-1] < 1300 else None  # a window that reaches further down is a real one (傷害履歷)

def dimmed(im): return np.asarray(im.crop((20, 1552, 112, 1592)).convert('RGB'))[..., 0].mean() < 130  # the red 選單 button goes dark behind a window

def wait_dim(dark, limit):
    """Wait until a window has opened (dark) or closed; looks only at the bottom strip of the screen, which is quick."""
    end = time.perf_counter() + limit
    while time.perf_counter() < end:
        if dimmed(device.view(1552, 1592)) == dark: return True
        time.sleep(0.01)
    return False

def steady(limit=1.5):
    """Exact picture of the open window once its inside has stopped moving (the battle keeps moving behind it)."""
    prev = None; end = time.perf_counter() + limit
    while True:
        im = device.view(); d = dialog(im); a = d and np.asarray(im.crop((40, d[0] + 10, 860, d[1] - 10)).convert('L')).astype(int); late = time.perf_counter() > end  # looking is quick, the exact picture is not
        if late or d and prev is not None and a.shape == prev.shape and abs(a - prev).mean() < 0.8: im = device.shot(); return im if dialog(im) else None
        prev = a if d else None; time.sleep(0.04)

def close(im, button):
    """Close the open window with its own button and make sure it is gone. button: 'x' (spirit; its lower button would USE the skill),
    'ok' (enemy, field) or 'back' (menu; the neighbouring buttons give up or restart)."""
    d = dialog(im); at = {'x': (70, d[0] + 24), 'ok': (450, d[1] - 95), 'back': (705, d[1] - 95)}[button]
    for _ in range(3):
        device.tap(*at)
        if wait_dim(False, 1.2): return
    raise SystemExit('a window did not close')

def open_panel(x, y):
    for _ in range(2):
        device.tap(x, y)
        if wait_dim(True, 1.2): return steady()
    return None

def lines(im, box, scale=2):
    c = im.crop(box); r = device.ocr([c.resize((c.width * scale, c.height * scale))])[0]
    return sorted(({'text': l['text'], 'x': box[0] + l['x'] / scale, 'y': box[1] + l['y'] / scale, 'w': l['w'] / scale, 'h': l['h'] / scale} for l in r), key=lambda l: (round(l['y'] / 14), l['x']))

def _sig(crop): return np.asarray(crop.convert('RGB').resize((16, 16), Image.BILINEAR)).astype(int)

def load_icons(): return json.load(open(ICONS, encoding='utf-8')) if os.path.exists(ICONS) else []

def icon_match(crop):
    """(difference, name) of the nearest known icon, allowing for a few pixels of shift."""
    K = [(np.frombuffer(base64.b64decode(i['sig']), 'uint8').reshape(16, 16, 3).astype(int), i['name']) for i in load_icons()]
    return min(((abs(_sig(ImageChops.offset(crop, x, y)) - k)[2:-2, 2:-2].mean(), n) for x in (-3, 0, 3) for y in (-3, 0, 3) for k, n in K), default=(999, None))

def icon_name(crop): d, n = icon_match(crop); return n if d < ICON_LIMIT else None  # None: not in stage-icons.json yet

LOOKALIKE = str.maketrans('儃値剰閬収囘趽', '值值剩闇收回防')  # letters OCR takes for others in these windows

def statuses(im, top, bottom, ix, x1):
    """Statuses in rows top..bottom of a window: an icon at ix and the lines right of it -> [{name, turns, value, text, group, y}]. A line in the icon column is a heading:
    強化, 弱化, 狀態異常 ... for what follows, anything else (AS特殊變化) is a status of its own."""
    a = np.asarray(im.convert('RGB')).astype(int)[top:bottom, ix:ix + 52]; on = ((a.max(axis=2) > 120) | (a.max(axis=2) - a.min(axis=2) > 70)).sum(axis=1) > 2
    e = np.flatnonzero(np.diff(np.r_[0, on.astype(int), 0])); icons = [(int(p), int(q)) for p, q in zip(e[::2], e[1::2]) if q - p >= 34 or q - p > 12 and (p == 0 or q == len(on))]; out, group, last = [], None, None
    im = im.copy()
    for p, q in icons: im.paste((30, 15, 15), (ix - 8, top + p, ix + 60, top + q))  # OCR takes icons for letters
    icons = [top + p for p, q in icons]
    for l in lines(im, (ix - 8, top, x1, bottom)):
        t = l['text'].replace(' ', '').translate(LOOKALIKE); t = re.sub(r'(?<=HP|TK)[:：,]?[·一ー‐-]+(?=\d)', ':-', re.sub(r'[(（]?\)P', '(HP', t)); head = l['x'] < ix + 90
        if head and (g := re.fullmatch(r'.{0,3}(強化|弱化|異常|特殊).{0,2}', t)): group = g[1]; continue
        i = next((y for y in icons if abs(y - l['y']) <= 14 and y != last), None)
        if i is None and not head and out: out[-1]['text'] += ' ' + t; continue
        if i is None and not head: continue  # the lower half of a status that is scrolled out
        last = i; out.append(dict(name=None, text=t, group=group, y=int((i if i is not None else l['y']) + 24), icon_row=i is not None))
    for s in out:
        m = re.search(r'(\d+)回合', s['text']); v = re.search(r'(?:值|率|HP)[、:：]([-+]?\d[\d,.，]*)', s['text']); s.update(turns=int(m[1]) if m else None, value=re.sub('[,，]', '', v[1]) if v else None)
    return out

def read_enemy(im, run_dir, tag):
    top, bottom = dialog(im); band = im.crop((60, top + 80, 840, top + 138))
    a = np.asarray(band.convert('RGB')).astype(int); cols = np.flatnonzero((a.max(axis=2) > 165).sum(axis=0) > 6); r = int(cols[-1]) if len(cols) else 780
    attr = attrs_of(a[8:52, max(0, r - 41):r + 3].astype('uint8')) if len(cols) else None  # the orb is the last thing in the band
    name = read_text(band.crop((0, 0, r - 41 if attr and r > 100 else 780, 58)), (2, 3, 1), lambda t: len(t) > 1 and t) or ''  # the name alone: with more lines OCR drops characters
    e = dict(name=re.sub('Boss$', '', name), attr=attr, boss=bool((a[:, :300, 0] > 200).any() and _colors(a[8:52, :300].astype('uint8')).get('P', 0) > 200))
    L = lines(im, (60, top + 138, 840, bottom - 150))
    race = next((re.search(r'種族.?(.+)', l['text'].replace(' ', '')) for l in L if '種族' in l['text'].replace(' ', '')), None); e['race'] = race[1] if race else None
    e['states'] = name_states([(im, s) for s in statuses(im, top + 190, bottom - 140, 40, 860)], 40, run_dir, tag); return e

def name_states(rows, x, run_dir, tag):
    """[(picture, status)] -> statuses named by their icon (x = left edge of the icons); a picture of an unknown one is kept."""
    for k, (im, s) in enumerate(rows):
        y = s.pop('y')
        if not s.pop('icon_row'): s['name'] = re.sub(r'還有.*|還剩.*', '', s['text']) or None; continue
        ic = im.crop((x, y - 24, x + 52, y + 24)); s['name'] = icon_name(ic)
        if not s['name']: f = f'{tag}_icon{k + 1}.png'; ic.save(os.path.join(run_dir, f)); s['icon'] = f
    return [s for im, s in rows]
def effects(p, dy):
    """All statuses of the open spirit window: every page, scrolled to its end. dy = battle_state.panel_dy. A fear or a curse can stand on page 2 only: not reading that cost a whole run."""
    top, bottom = 528 + dy, 752 + dy; box = lambda im: np.asarray(im.crop((200, top, 790, bottom)).convert('RGB')); out = []
    def still():
        q = box(device.view())
        for _ in range(16):
            time.sleep(0.06); r = box(device.view())
            if abs(r.astype(int) - q).mean() < 0.4: break
            q = r
        return box(device.shot())
    arrow = np.asarray(p.crop((164, 600 + dy, 190, 640 + dy)).convert('RGB')).astype(int); more = ((arrow.max(axis=2) - arrow.min(axis=2)) > 90).sum() > 60; first = None  # the arrow right of 1/2
    for page in range(4 if more else 1):
        if page: device.tap(176, 620 + dy); time.sleep(0.35)
        a = still(); tall = a
        if first is None: first = a
        elif abs(first.astype(int) - a).mean() < 1.5: break  # round again
        for _ in range(8 if np.ptp(a[-60:, 14:560].astype(int).max(axis=2), axis=1).max() > 60 else 0):  # an empty last line: nothing to scroll to
            device.swipe(480, bottom - 20, 480, top + 45, 400); time.sleep(0.25); b = still(); d = scrolled(a.astype(int).mean(axis=2), b.astype(int).mean(axis=2), 150)
            if d < 3: break
            tall = np.concatenate([tall, b[len(b) - d:]]); a = b
        im = Image.new('RGB', (900, len(tall) + 20), (30, 15, 15)); im.paste(Image.fromarray(tall), (200, 0)); out += [(im, s) for s in statuses(im, 0, len(tall), 214, 790)]
    return out

def red_button(im, y0=700, y1=1500, x0=305, x1=370):
    """y of a red button (left of its lettering), or None. A greyed one is not found."""
    a = np.asarray(im.convert('RGB')).astype(int)[y0:y1, x0:x1]; r = np.flatnonzero(((a[..., 0] > 170) & (a[..., 1] < 125) & (a[..., 2] < 110)).mean(axis=1) > 0.55)
    run = max(np.split(r, np.flatnonzero(np.diff(r) > 6) + 1), key=len); return y0 + int(run[0] + run[-1]) // 2 if 35 < len(run) < 100 else None

def skill_button(p, which=9):
    """y of 發動技能 for that stage (the last one when there are fewer) in an open spirit window; None when it cannot be used now."""
    L = [l for l in lines(p, (60, 800, 860, 1400)) if '發動技能' in l['text'].replace(' ', '')]
    if not L: return red_button(p, 900 + battle_state.panel_dy(p))  # OCR sometimes loses a letter
    k = L[min(which, len(L)) - 1]; lit = np.asarray(p.crop((int(k['x']) - 40, int(k['y']) - 6, int(k['x']) - 10, int(k['y']) + 20)).convert('RGB')).astype(int).max(axis=2).mean() >= 130
    return int(k['y'] + k['h'] / 2) if lit else None

def foes_hp(im, dy):
    """目前敵人的總HP: some skills print it, in red, which the OCR only reads as black on white."""
    a = np.asarray(im.crop((150, 850 + dy, 860, min(1600, 1420 + dy))).convert('RGB')).astype(int); red = a[..., 0] - a[..., 1:].max(axis=2)
    if (red[:, :540] > 90).sum() < 500 or not (red[:, :540] > 90).any(axis=1)[100:].any(): return None  # no red text (right of it is the orange 說明 button)
    c = Image.fromarray(np.clip(255 - 1.6 * red, 0, 255).astype('uint8'))
    return read_text(c, (2, 3, 4), lambda t: int(re.sub(r'\D', '', m[1])) if (m := re.search(r'總\D{1,5}(\d[\d,.，·]{4,})', t)) else None)

def read_field_effects(im):
    top, bottom = dialog(im); t = [l['text'].replace(' ', '') for l in lines(im, (60, top + 60, 840, bottom - 150))]
    return field_rows(t)

def field_rows(t):
    """防護領域 / 效果值:1000 / 尚有10回合 -> [{name, value, turns, text}]"""
    out = []
    if any('沒有賦予' in x for x in t): return out
    for x in t:
        v, n = re.search(r'效果值[:：]([\d,.]+)', x), re.search(r'(\d+)回合', x)
        if not out or not (v or n) and out[-1]['turns'] is not None: out.append(dict(name=x, value=None, turns=None, text=x)); continue
        out[-1]['text'] += ' ' + x; out[-1].update({k: re.sub('[,.]', '', m[1]) if k == 'value' else int(m[1]) for k, m in (('value', v), ('turns', n)) if m})
    return out

def read_menu(im):
    """任務狀況: figures row by row, then the missions and what else is listed."""
    top, bottom = dialog(im); row = lambda i, x0: im.crop((x0, top + 92 + 50 * i, 800, top + 142 + 50 * i))
    t = [''.join(l['text'] for l in r).replace(' ', '') for r in device.ocr([row(i, 60) for i in range(5)])]
    num = lambda i, p: (m[1] if (m := re.search(p, t[i])) else None)
    out = dict(battle=number(np.asarray(row(0, 560).convert('RGB')).min(axis=2) > 150), correct=num(1, r'([\dO]+)題[(（]'), asked=num(1, r'全([\dO]+)題'),
               streak=num(2, r'([\dO]+)題'), avgSeconds=num(3, r'([\d.·,O]+)秒'), excellent=num(4, r'([\dO]+)次'))
    for k, v in out.items(): out[k] = v and re.sub('[·,]', '.', v.replace('O', '0'))
    rest = [l['text'].replace(' ', '') for l in lines(im, (60, top + 350, 850, bottom - 270))]
    out['missions'] = [x.lstrip('・•·') for x in rest if x[:1] in '・•·']; out['other'] = [x for x in rest if x[:1] not in '・•·' and x not in ('成就任務', 'PASS情報')]
    return out

def value(mask):
    """A number of the damage log; its commas are dropped (they are much shorter than a digit)."""
    b = blobs(mask); h = [int(g.any(axis=1).sum()) for g in b]; t = ''.join(number(g) for g, k in zip(b, h) if k > 0.6 * max(h)); return int(t) if t.isdigit() else None

def slot(a, x0, y):
    """Which of the dots under a card in the damage log is lit -> 2 (second)."""
    v = a[y + 42:y + 48, x0:x0 + 81].min(axis=2).max(axis=0)  # white = lit, grey = the others
    e = np.flatnonzero(np.diff(np.r_[0, (v > 60).astype(int), 0])); v = [int(v[p:q].max()) for p, q in zip(e[::2], e[1::2]) if q - p >= 3]; return int(np.argmax(v)) + 1 if v else None

def hit_type(text, mask):
    """AS傷害, SS傷害, 傷害 ... OCR sometimes leaves the first two letters out: then they are told by the shape of the first (A is narrow at the top)."""
    text = re.sub(r'^[^A-Za-z\u4e00-\u9fff]+', '', text).replace('潽', '潛') or None; text = m[1].upper() + '傷害' if text and (m := re.fullmatch(r'(?i)([as]s)[^\u4e00-\u9fff]*害?', text)) else text  # OCR: ASfZ害
    if text and len(re.findall('[\u4e00-\u9fff]', text)) < 2: text = None
    cols = np.flatnonzero(mask.any(axis=0))
    if text in ('傷害', '回復') and len(cols) and cols[-1] - cols[0] > 80:
        g = blobs(mask)[0]; ys = np.flatnonzero(g.any(axis=1)); w = lambda y: np.ptp(np.flatnonzero(g[y])) + 1; text = ('AS' if w(ys[2]) < 0.6 * w(ys[-3]) else 'SS') + text
    return text

def log_rows(im):
    """One screen of 傷害履歷, top to bottom: ('turn', y, battle, turn), ('sum', y, group, total), ('hit', y, dict).
    The dark number boxes show where the rows are; numbers are compared with the font (OCR drops short ones)."""
    a = np.asarray(im.convert('RGB')).astype(int); out = []; crops = []
    def boxes(x):
        e = np.flatnonzero(np.diff(np.r_[0, (abs(a[250:1340, x] - (33, 16, 0)).max(axis=1) < 14).astype(int), 0])) + 250; return [(int(p), int(q)) for p, q in zip(e[::2], e[1::2]) if q - p >= 38]
    hit = boxes(700); total = [b for b in boxes(550) if not any(abs(b[0] - h[0]) < 9 for h in hit)]
    for p, q in hit:
        c = _colors(a[p - 38:p - 4, 374:404].astype('uint8')); crops.append(im.crop((400, p - 46, 742, p - 4)))
        out.append(('hit', p, dict(by=slot(a, 162, p), to=slot(a, 274, p), attr=ATTR_OF.get(max((k for k in c if k in ATTR_OF), key=c.get, default=None)), value=value(a[p:q, 378:738].min(axis=2) > 150))))
    for p, q in total: crops.append(im.crop((130, p - 46, 600, p - 4))); out.append(('sum', p, None, value(a[p:q, 138:560].min(axis=2) > 150)))
    read = lambda k: [''.join(l['text'] for l in r).replace(' ', '') for r in device.ocr([c.resize((c.width * k, c.height * k)) for c in crops])]
    text = [max(t, key=len) for t in zip(read(2), read(3))] if crops else []  # at some sizes OCR leaves out the AS of AS傷害
    for k, t in enumerate(text):
        if out[k][0] == 'hit': out[k][2]['type'] = hit_type(t, np.asarray(crops[k].convert('RGB')).min(axis=2) > 150)
        else: out[k] = ('sum', out[k][1], '→'.join({'敵': '敵', '我': '我'}[c] for c in re.findall('[敵我]', t)[:2]) + (' 回復' if '回' in t.split('計')[-1] else ' 傷害'), out[k][3])
    out += [('turn', l['y'], int(m[1]), int(m[2])) for l in device.ocr([im])[0] if (m := re.search(r'第(\d+)戰(\d+)回合', l['text'].replace(' ', '')))]
    return sorted(out, key=lambda r: r[1])

def scrolled(a, b, usual=610):
    """How far the list moved from picture a to b. Hits that look alike fit at every row height: of the good fits take the one nearest to
    what the swipe usually does (slow, so the list does not glide on). shortcut: a last page of more than 7 equal hits stays ambiguous; damage_log then reports ok = False."""
    n = min(900, len(a) - 40); c = np.array([abs(a[d:] - b[:len(b) - d]).mean() for d in range(n)])
    if c[0] < 0.3: return 0  # the end of the list
    low = [d for d in range(1, n - 1) if c[d] <= c[d - 1] and c[d] <= c[d + 1] and c[d] < c.min() + 3]
    return min(low, key=lambda d: abs(d - usual)) if low else int(c.argmin())

def folded(im, y):
    """The arrow on the 詳細 button of a group: down = its rows are hidden."""
    w = (np.asarray(im.crop((706, y - 14, 740, y + 20)).convert('RGB')).min(axis=2) > 200).sum(axis=1); ys = np.flatnonzero(w)
    return len(ys) > 5 and w[ys[2]] > w[ys[-3]]

def damage_log(at=LOG):
    """The newest turn of 傷害履歷 hit by hit (at = its button; the menu must be open): {battle, turn, hits: [{group, by, to, type, attr, value}], totals, ok}.
    ok = the hits of every group add up to the game's own total."""
    device.tap(*at); time.sleep(1.0); rows, off, top, taps, waits = {}, 0, None, 0, 0; grey = lambda im: np.asarray(im.crop((160, 250, 740, 1340)).convert('L')).astype(int)[:, ::4]
    def still():
        """The list when it has stopped gliding."""
        p = device.shot()
        for _ in range(12):
            time.sleep(0.12); q = device.shot()
            if abs(grey(p) - grey(q)).mean() < 0.3: break
            p = q
        return q
    im = still()
    for _ in range(40):
        R = log_rows(im); heads = [r for r in R if r[0] == 'turn']
        if top is None:
            if not heads: break  # nothing logged yet
            top = heads[0]
        end = next((r[1] for r in heads if r[2:] != top[2:]), 9999); R = [r for r in R if r[1] < end and r[0] != 'turn']
        fold = [r[1] for r in R if r[0] == 'sum' and r[1] < 1300 and folded(im, r[1])]
        if fold and taps < 8:  # from the bottom up: opening one does not move those above it
            for y in fold[::-1]: device.tap(684, y); time.sleep(0.25)
            im = still(); taps += 1; continue
        if R and R[-1][0] == 'sum' and R[-1][1] < 1100 and not folded(im, R[-1][1]) and waits < 8: waits += 1; im = still(); continue  # its rows are still unfolding
        for r in R:  # rows by their place in the whole list: neighbouring pictures overlap
            y = next((y for y in rows if abs(r[1] + off - y) < 25), r[1] + off)
            if 300 < r[1] < LOG_END and (y not in rows or r[0] == rows[y][0] == 'sum' and len(r[2]) > len(rows[y][2])): rows[y] = r  # OCR sometimes loses part of a heading
        if end < 9999: break
        device.swipe(450, 1150, 450, 550, 1500); new = still(); moved = scrolled(grey(im), grey(new))
        if moved < 3: break
        off += moved; im = new
    for _ in range(4):  # 關閉; a tap while the list still glides only stops it
        device.tap(*LOG_CLOSE); time.sleep(0.8); t = np.asarray(device.shot().crop((130, LOG_TITLE, 330, LOG_TITLE + 30)).convert('RGB')).astype(int).mean(axis=(0, 1))
        if not (t[1] > 60 and t[1] > 2 * t[0]): break  # the green title bar is gone
    if top is None: return None
    hits, totals, group = [], {}, None
    for y in sorted(rows):
        r = rows[y]
        if r[0] == 'sum': group = r[2] if r[2] not in totals else r[2] + ' 2'; totals[group] = r[3]
        else: hits.append(dict(r[2], group=group))
    for h in hits:  # a label OCR could not read: as the others of its group
        same = [x['type'] for x in hits if x['group'] == h['group'] and x['type']]; h['type'] = h['type'] or (max(same, key=same.count) if same else '傷害')
        if not re.fullmatch('(AS|SS)?傷害', h['type']): h['attr'] = None  # only attacks carry an attribute badge
    return dict(battle=top[2], turn=top[3], hits=hits, totals=totals, ok=all(sum(h['value'] or 0 for h in hits if h['group'] == k) == v for k, v in totals.items()))

# ---- a whole state -----------------------------------------------------------------------------------------
def ready(im):
    """Genre-select screen: nothing dimmed and the four pale buttons are there."""
    if dimmed(im): return False
    a = np.asarray(im.convert('RGB')).astype(int)
    rims, light = ((1225, 1489), 215) if device.PHONE else ((1202, 1462), 165)  # the lower white rims; a note can hide the upper ones. On the answer screen a bright attack passed all the tests below
    pale = [a[y - 5:y + 6, x:x + 180].min(axis=2).max(axis=0).mean() > light for y in rims for x in (220, 620)]
    if a[rims[0] - 14:rims[0] - 4, 465:490].min(axis=2).mean() > 180: return False  # an answer lies across the gap between the buttons
    if device.PHONE: return all(pale)
    if sum(pale) < 2 or not all(p or np.median(a[y - 45:y + 45, x + 20:x + 180].max(axis=2)) < 40 for p, (x, y) in zip(pale, GENRE)): return False  # some questions have a black button without an edge
    m = a[1552:1592, 20:112].mean(axis=(0, 1))
    if m[0] < 160 or m[0] < m[1] + 25: return False  # the red 選單 button; the result screen is only pale there
    above, below = ([a[y + d:y + d + 12, x + 60:x + 130].min(axis=2).mean() for p, (x, y) in zip(pale, GENRE) if p] for d in (-52, 52))
    return min(above) > 110 or min(map(max, above, below)) > 170  # the logo of an event genre covers the spot above; glowing attacks reach 156

def wait_ready(limit=15):  # the note 問題類型屬性提昇 blinks over the buttons in the first turn of a battle, so one look is not enough
    end = time.perf_counter() + limit
    while not ready(device.shot()):
        if time.perf_counter() > end: raise SystemExit('not on the genre-select screen')

def snap(run, quick=False, note=None, label=None):
    d = os.path.join(RUNS, run); os.makedirs(d, exist_ok=True); f = os.path.join(d, 'states.jsonl'); n = len(quiz._read(f)); tag = f'{n:03d}'
    wait_ready(); time.sleep(0.2); end = time.time() + 6
    while not (ready(im := device.shot()) and orbs(im)) and time.time() < end: time.sleep(0.2)  # the buttons are there before the enemies of the next battle
    im.save(os.path.join(d, f'{tag}.png')); frames = [im] + [device.view(980, 1440) for _ in range(9)]
    found = orbs(im); turns = attack_turns(im, found)
    text = ' '.join(l['text'] for l in lines(im, (0, 600, 900, 1500), 1)).replace(' ', '')
    s = dict(n=n, t=time.strftime('%F %T'), label=label, note=note, chain=chain(im), modes=[], buttons=genres(frames, d, tag), enemies=[], field=[])
    if '正答率' in text or '正確率' in text or re.search(r'\d+%.*\d+%', text): s['modes'].append('知識驅動'); s['modeText'] = text
    s['modes'] += sorted({b['type'] for b in s['buttons'] if b.get('type')})
    if any('/' in (b['attr'] or '') for b in s['buttons']): s['modes'].append('多色題板')
    p = open_panel(*FIELD)
    if p: s['field'] = read_field_effects(p); p.save(os.path.join(d, f'{tag}_field.png')) if s['field'] else None; close(p, 'ok')
    for i, o in enumerate(found):
        e = dict(pos=i + 1, hpRatio=hp_ratio(im, o), turns=turns[i]); p = open_panel(*body(o))
        if p: p.save(os.path.join(d, f'{tag}_e{i + 1}.png')); e.update(read_enemy(p, d, f'{tag}_e{i + 1}')); close(p, 'ok')
        s['enemies'].append(e)
    if not quick:
        p = open_panel(*MENU) or open_panel(*MENU)  # the first tap can fall into the entry animation of a battle
        if p:
            s['quest'] = read_menu(p)
            if label == 'after':
                D = s['damage'] = damage_log()
                if D and (note or '').startswith('ss'): D['hits'] = [h for h in D['hits'] if 'SS' in h['type']]; s['damage'] = D if D['hits'] else None  # the log still shows the turn before
                p = None if wait_dim(False, 1) else steady()  # closes the menu too
            if p: close(p, 'back')
        s['allies'], s['down'] = {}, []
        for i, x in enumerate(SPIRIT_X):
            p = open_panel(x, SPIRIT_Y)
            if not p: s['down'].append(i + 1); continue  # the panel of a fallen spirit does not open
            q = os.path.join(d, f'{tag}_p{i + 1}.png'); p.save(q); a = battle_state.read_panel_image(q); dy = a.pop('_dy', 0); a.pop('effects', None); a.update(pos=i + 1, ready=red_button(p, 900 + dy) is not None, foesHp=foes_hp(p, dy) if re.search('總|合計', ''.join(k['text'] for k in a.get('skills') or [])) else None); a['states'] = name_states(effects(p, dy), 214, d, f'{tag}_p{i + 1}')
            name = a.pop('name') or f'#{i + 1}'; s['allies'][name if name not in s['allies'] else f'{name}#{i + 1}'] = a; close(p, 'x')
    L = quiz._read(f); s['changes'], s['hits'] = changes(L[-1], s) if L else [], damage_text(s['damage']) if s.get('damage') else []  # as text, for the web page
    quiz.append(f, s); return s

def act(run, action, quick=False, at=0.3):
    d = os.path.join(RUNS, run); L = quiz._read(os.path.join(d, 'states.jsonl')); words = action.split(); kind = words[0]; n = int(words[1])
    if not L or not L[-1].get('label') or not (quick or L[-1].get('allies')) or time.time() - time.mktime(time.strptime(L[-1]['t'], '%Y-%m-%d %H:%M:%S')) > 120: snap(run, quick, label='before')
    wait_ready()
    rec = dict(action=action)
    if kind == 'answer': rec['answer'] = quiz.turn(*GENRE[n - 1], at)
    elif kind == 'target':
        device.tap2(*body(orbs(device.shot())[n - 1]))  # one tap or a long press only opens its panel
    elif kind == 'ss':
        p = open_panel(SPIRIT_X[n - 1], SPIRIT_Y)
        if not p: raise SystemExit('the spirit panel did not open')
        y = skill_button(p, int(words[2]) if len(words) > 2 else 9)
        if not y: close(p, 'x'); raise SystemExit('this skill cannot be used now')
        device.tap(450, y)
    else: raise SystemExit(f'unknown action {kind}')
    time.sleep(1.2); end = time.perf_counter() + 40; calm = out = 0
    while time.perf_counter() < end and calm < 3 and out < 12:
        im = device.view(); calm = calm + 1 if ready(im) else max(0, calm - 0.5); time.sleep(0.15)  # -0.5: the blinking note
        c = np.asarray(im.crop((20, 1552, 112, 1592)).convert('RGB')).astype(int).mean(axis=(0, 1)); out = 0 if c[0] > c[1] + 25 else out + 1  # no red 選單 button: not in battle any more
    if calm < 3: rec['end'] = 'left the battle (stage cleared, all down, or an event window)'
    quiz.append(os.path.join(d, 'actions.jsonl'), dict(rec, after=len(quiz._read(os.path.join(d, 'states.jsonl'))), t=time.strftime('%F %T')))
    return rec, (snap(run, quick, label='after', note=action) if calm >= 3 else None)

def seconds(t):
    """The game always shows two decimals; the point, or all before it ('?'), is sometimes lost in reading."""
    return re.sub(r'^(\d*)(\d\d)秒$', lambda m: f"{m[1] or '?'}.{m[2]}秒", t)

def result(run):
    """On the result screen: 通關成績 (answers, average answer time, EXCELLENT), the hits of the last turn, then learn from 問答手冊."""
    os.makedirs(os.path.join(RUNS, run), exist_ok=True)
    title = lambda im, box: ''.join(l['text'] for l in device.ocr([im.crop(box)])[0]).replace(' ', '')
    for _ in range(12):  # rewards and counting figures first
        im = device.shot()
        if '問答成績' in title(im, (300, 560, 600, 620)): break
        if '手冊' in title(im, (80, 420, 310, 490)) and not np.asarray(im.crop((130, 440, 260, 470))).mean() < 60: device.tap(450, 455)
        elif 'OK' in title(im, (340, 920, 570, 1010)): device.tap(450, 964)
        time.sleep(1.5)
    else: raise SystemExit('not on the result screen')
    t = {l['text'].replace(' ', ''): l['y'] for l in lines(im, (150, 660, 420, 920))}; v = [(l['y'], l['text'].replace(' ', '')) for l in lines(im, (450, 660, 780, 920))]
    s = dict(t=time.strftime('%F %T'), label='result', score={re.sub('^EXC.*', 'EXCELLENT', k): next((seconds(x.replace('·', '.')) for q, x in v if abs(q - y) < 18), None) for k, y in t.items()}, damage=damage_log((708, 1016))); s['hits'] = damage_text(s['damage']) if s['damage'] else []
    im = device.shot()
    if '問答成績' in title(im, (300, 560, 600, 620)): device.tap(450, 1016); time.sleep(1.2)
    quiz.append(os.path.join(RUNS, run, 'results.jsonl'), s); quiz.book(); return s

# ---- the state at a glance -----------------------------------------------------------------------------------
STOP = {'屬性結界': '要先打破', '鐵壁防禦': '每下只扣 1', '屬性防禦': '要先解除', '阻隔傷害': '', '防護牆': '', '技能反彈': '放 SS 會被反擊', '物理反擊': '', '蓄力': '下次行動是大招', '注意': ''}

def alerts(s):
    """What can lose the battle, from a state."""
    out = []
    for name, a in (s.get('allies') or {}).items():
        who, hp, top = f"我{a['pos']} {name}", a.get('hp'), a.get('maxHp'); S = {x['name']: x for x in a.get('states', [])}
        if not hp or not top: out.append(f'{who}：HP 沒讀到，要用眼睛看'); continue
        if 'SS封印' in S: out.append(f'{who}：SS 被封印')
        elif '恐怖' in S: out.append(f'{who}：恐怖，HP {hp / top:.0%}，' + ('SS 已鎖' if hp * 2 <= top else f'再掉 {hp - top // 2:,} 就鎖 SS（扣血、解除加成都算）'))
        if '詛咒' in S: out.append(f"{who}：詛咒，還有 {S['詛咒']['turns']} 回合")
        if hp < top * 0.3: out.append(f'{who}：HP 只剩 {hp:,}（{hp / top:.0%}）')
        if (last := [x['name'] or x['text'][:8] for x in a.get('states', []) if x['turns'] == 1]): out.append(f"{who}：這回合後消失 → {'、'.join(last)}")
        if (odd := [x.get('icon') for x in a.get('states', []) if x.get('icon')]): out.append(f"{who}：不認得的狀態圖示 {'、'.join(odd)}")
    out += [f'我{i}：視窗打不開（倒下，或沒點到）' for i in s.get('down') or []]
    for e in s['enemies']:
        bad = [x for x in e.get('states', []) if x['name'] in STOP]; out += [f"敵{e['pos']} {e.get('name')}：{x['name']}（{x['text']}）{STOP[x['name']]}" for x in bad]
        if not e.get('name'): out.append(f"敵{e['pos']}：視窗沒讀到")
    return out

def passes(q): return int(m[1]) if (m := re.search(r'(\d)/3', ''.join(q.get('other') or []))) else None

def charge(x): return f"{x['cd']} 題的" + (f"還差 {x['remaining']} 題" if x['remaining'] else '好了' if x['remaining'] == 0 else '？')

def brief(s):
    """A state as a short table."""
    q = s.get('quest') or {}; st = lambda L: '；'.join((x['name'] or '？') + (f" {x['value']}" if x['value'] else '') + (f" 剩{x['turns']}" if x['turns'] else '') for x in L) or '無'
    out = [f"第 {q['battle']} 戰　連鎖 {s['chain']}　答對 {q.get('correct')}/{q.get('asked')}　PASS 剩 {passes(q)}" if q else f"連鎖 {s['chain']}"]
    out += ['領域：' + '；'.join(f['text'] for f in s['field'])] if s['field'] else []
    out += [f"敵{e['pos']} {e.get('name')}（{e.get('attr')}・{e.get('race')}）HP {e['hpRatio']:.0%}　{e['turns']} 回合後攻擊　{st(e.get('states', []))}" for e in s['enemies']]
    if (hp := next((a['foesHp'] for a in (s.get('allies') or {}).values() if a.get('foesHp')), None)): out.append(f'敵人總 HP {hp:,}')
    for name, a in (s.get('allies') or {}).items():
        k = [x for x in a.get('skills') or [] if x.get('cd')]; hp, top = a.get('hp') or 0, a.get('maxHp') or 0
        out.append(f"我{a['pos']} {name}　HP {hp:,}/{top:,}（{hp / max(top, 1):.0%}）　ATK {a.get('atk') or 0:,}　SS {'可放' if a.get('ready') else '不能放'}" + (f"（{'、'.join(charge(x) for x in k)}）" if k else '') + f"　{st(a['states'])}")
    out += ['題目：' + '｜'.join(f"{i + 1} {b['attr'] if len(b['attr'] or '') < 9 else 'ALL'} {b['genre'] or '？'}{'（大結晶）' if b.get('type') == '大結晶' else ''}" for i, b in enumerate(s['buttons']))]
    return '\n'.join(out + ['⚠ ' + a for a in alerts(s)])

# ---- reading a run back ------------------------------------------------------------------------------------
def pair(A, B):
    """[(enemy before, enemy after)], None where there is none. Those left keep their order but move up when one falls, so of
    enemies with one name take the pairing in which HP did not rise and the attack counter went down one."""
    out = []; cost = lambda x, y: 9 * (y['hpRatio'] > x['hpRatio'] + 0.02) + abs((y['turns'] or 1) - max(1, (x['turns'] or 1) - 1)) + abs(x['hpRatio'] - y['hpRatio'])
    for name in dict.fromkeys(e.get('name') for e in A + B):
        x, y = ([e for e in L if e.get('name') == name] for L in (A, B)); k = min(len(x), len(y))
        best = min(((c, d) for c in combinations(x, k) for d in combinations(y, k)), key=lambda p: sum(map(cost, *p))) if k else ((), ())
        out += list(zip(*best)) + [(e, None) for e in x if e not in best[0]] + [(None, e) for e in y if e not in best[1]]
    return sorted(out, key=lambda p: (p[0] or p[1])['pos'])

def state_changes(who, A, B):
    out = []
    for key in sorted(A.keys() | B.keys(), key=str):
        p, q = A.get(key), B.get(key)
        if not q: out.append(f'{who} 狀態解除：{key[0]} {p["text"]}')
        elif not p: out.append(f'{who} 新狀態：{key[0]} {q["text"]}')
        else:
            if p['value'] != q['value']: out.append(f'{who} {key[0]} 效果值 {p["value"]} → {q["value"]}')
            if p['turns'] != q['turns']: out.append(f'{who} {key[0]} 剩餘回合 {p["turns"]} → {q["turns"]}')
    return out

def changes(a, b):
    """Human-readable differences between two states."""
    out = []; say = lambda what, x, y: out.append(f'{what} {x} → {y}') if x != y else None
    q = [(x.get('quest') or {}).get('battle') for x in (a, b)]
    if all(q): say('戰鬥', *q)  # quick states do not read it
    btn = lambda s: '｜'.join('・'.join(map(str, filter(None, [x['attr'], x['genre'], x.get('type'), *x['bonus']]))) for x in s['buttons'])
    if (b.get('note') or '').startswith('ss'): say('題板', btn(a), btn(b))  # new buttons come with every question anyway
    say('連鎖', a['chain'], b['chain']); say('模式', a['modes'], b['modes']); fd = lambda s: {(f['name'], None): f for f in s['field']}; out += state_changes('領域', fd(a), fd(b)); out += [f'精靈{i} 倒下' for i in b.get('down') or [] if i not in (a.get('down') or [])]
    st = lambda e: {(s['name'] or re.sub(r'\d+回合', '', s['text']), s['value']): s for s in e.get('states', [])}
    A, B = a['enemies'], b['enemies']
    if {e.get('name') for e in A} & {e.get('name') for e in B} or not (A and B):
        for x, y in pair(A, B):
            who = f"敵{(x or y)['pos']} {(x or y).get('name')}"
            if not y: out.append(f'{who} 倒下'); continue
            if not x: out.append(f'{who} 出現'); continue
            abs(x['hpRatio'] - y['hpRatio']) < 0.006 or say(f'{who} HP%', round(x['hpRatio'] * 100, 1), round(y['hpRatio'] * 100, 1)); say(f'{who} 攻擊回合', x['turns'], y['turns'])
            out += state_changes(who, st(x), st(y))
    else: out.append('換一戰：' + '、'.join(e.get('name') or '?' for e in b['enemies']))
    for k in (a.get('allies') or {}).keys() & (b.get('allies') or {}).keys():
        x, y = a['allies'][k], b['allies'][k]
        for f, t in (('hp', 'HP'), ('maxHp', 'HP上限'), ('atk', 'ATK'), ('charge', 'SS充能')): say(f'{k} {t}', x.get(f), y.get(f))
        out += state_changes(k, st(x), st(y))
    return out

def damage_text(D):
    """Hits of a turn as lines, equal attackers and targets put together: 精靈1→敵2 AS傷害 水 3下 12,345."""
    out = {}
    for h in D['hits']:
        who = {'敵': '敵', '我': '精靈'}; me, foe = (who.get(c, '?') for c in (h['group'] or '??')[:3:2])
        out.setdefault((f"{me}{h['by'] or '?'}→{foe}{h['to'] or '?'} {h['type']} {h['attr'] or ''}"), []).append(h['value'] or 0)
    return [f'{k} {len(v)}下 {sum(v):,}' for k, v in out.items()] + ([] if D['ok'] else ['（逐擊加總與遊戲合計不符，有漏讀）'])

def show(run):
    L = quiz._read(os.path.join(RUNS, run, 'states.jsonl'))
    for i, s in enumerate(L):
        print(f"[{s['n']}] {s['t']} {s.get('label') or ''} {s.get('note') or ''}")
        if i == 0 or not ({e.get('name') for e in s['enemies']} & {e.get('name') for e in L[i - 1]['enemies']}):
            print('  ', '戰鬥', (s.get('quest') or {}).get('battle'), '模式', s['modes'] or '一般', '領域', '；'.join(f['text'] for f in s['field']) or '無', '連鎖', s['chain'])
            for e in s['enemies']: print(f"   敵{e['pos']} {e.get('name')}（{e.get('attr')}・{e.get('race')}）HP {e['hpRatio']:.0%} 攻擊回合 {e['turns']}", '；'.join(f"{x['name'] or x.get('icon')}：{x['text']}" for x in e.get('states', [])))
        if i:
            for c in changes(L[i - 1], s): print('   ·', c)
            for c in damage_text(s['damage']) if s.get('damage') else (): print('   傷害', c)

if __name__ == '__main__':
    arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
    pos = [a for i, a in enumerate(sys.argv[1:], 1) if not a.startswith('--') and sys.argv[i - 1] not in ('--at', '--note', '--attr')]
    cmd = pos[0] if pos else ''; quick = '--quick' in sys.argv
    if cmd == 'snap': print(json.dumps(snap(pos[1], quick, arg('--note')), ensure_ascii=False, indent=1))
    elif cmd == 'act':
        rec, s = act(pos[1], ' '.join(pos[2:]), quick, float(arg('--at', 0.3))); print(json.dumps(rec, ensure_ascii=False))
        L = quiz._read(os.path.join(RUNS, pos[1], 'states.jsonl'))
        if s and len(L) > 1: print('\n'.join(changes(L[-2], s) + (damage_text(s['damage']) if s.get('damage') else [])))
    elif cmd == 'result': s = result(pos[1]); print(s['score']); print('\n'.join(damage_text(s['damage']) if s['damage'] else []))
    elif cmd == 'auto':
        want = arg('--attr', ''); s = None
        for _ in range(int(pos[2])):
            B = (s or snap(pos[1], True, label='before'))['buttons']; k = max(range(4), key=lambda i: (bool(want) and want in (B[i]['attr'] or ''), len(B[i]['bonus'])))
            rec, s = act(pos[1], f'answer {k + 1}', True, float(arg('--at', 0.3))); a = rec.get('answer') or {}; print(k + 1, a.get('took'), a.get('correct'), a.get('q'), '->', a.get('a'), rec.get('end', ''), flush=True)
            if not s: break
    elif cmd == 'see': print(brief(snap(pos[1] if len(pos) > 1 else 'see', quick)))
    elif cmd == 'show': show(pos[1])
    elif cmd == 'start':
        s = quiz._read(os.path.join(RUNS, pos[1], 'states.jsonl'))[int(pos[2]) if len(pos) > 2 else -1]
        print(json.dumps(dict(battle=None, note=f"{pos[1]} [{s['n']}] {s['t']}", state=dict(allies=s.get('allies', {}), enemies=s['enemies'], chain=s['chain'])), ensure_ascii=False, indent=1))
    elif cmd == 'icon':
        L = [i for i in load_icons()]; L.append(dict(name=pos[2], sig=base64.b64encode(_sig(Image.open(os.path.join(RUNS, pos[1]))).astype('uint8').tobytes()).decode()))
        open(ICONS, 'w', encoding='utf-8', newline='\n').write('[\n' + ',\n'.join(json.dumps(i, ensure_ascii=False) for i in L) + '\n]\n'); print(len(L), 'icons known')
    else: sys.exit(__doc__)
