"""Read every owned card and vault of a real phone account. Read-only: never taps a card (on this screen a tap switches 最愛), only ">" and the vault menu,
and stops when a screen is not the expected one. For a USB phone with a 1440x3120 screen; the emulator version is box.py.
Open 卡片 → 統一加入我的最愛 yourself (filter on "show all"), and touch the screen once: the game ignores taps while it is dimmed.
usage: python phone_cards.py record PART FIRST LAST --serial S   pages on screen -> pictures in %TEMP%/wiz. PART = main (持有卡片) or v1..v9 (保管庫N)
       python phone_cards.py vault N --serial S                  switch the vault tab to 保管庫N (4 vaults)
       python phone_cards.py list --acct NAME PART=COUNT ...     pictures -> box/NAME/cards.tsv; COUNT = the 所有數 shown in the game
box/NAME/eye.txt holds decisions made by eye, e.g. "main ok 6-26 6-27" / "main bad 35-30" (page-position); the sheets sheet_PART_*.png in %TEMP%/wiz show what needs a look."""
import collections, glob, os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageDraw
import box
from box import HEAD, PAGE, TMP, Stop, feat, read, tiles
from icons import INDEX, Matcher, _unit

# ---------- phone ----------
SERIAL = []
def adb(*a): return subprocess.run([box.ADB, *SERIAL, *a], capture_output=True, timeout=15).stdout
def grab():
    raw = adb('exec-out', 'screencap')
    if len(raw) < 16: raise Stop('no picture from the phone')
    w, h = np.frombuffer(raw[:8], '<u4').tolist()
    if (w, h) != (1440, 3120): raise Stop(f'screen is {w}x{h}, not 1440x3120')
    return Image.fromarray(np.frombuffer(raw, np.uint8, offset=len(raw) - w * h * 4).reshape(h, w, 4)[:, :, :3]).crop((0, 280, 1440, 2840)).resize((900, 1600), Image.LANCZOS)
def tap(x, y):
    if b'tw.sonet.wiz' not in adb('shell', 'dumpsys window 2>/dev/null | grep mCurrentFocus'): raise Stop('the game is not in front')
    adb('shell', 'input', 'tap', str(round(x * 1.6)), str(round(y * 1.6 + 280)))

def not_loaded(t):
    """Until the picture is there the game shows a dark brown circle."""
    a = np.asarray(t).astype(int)[45:90, 20:85].reshape(-1, 3); r, g, b = a.mean(0); return 45 < r < 100 and g < .62 * r and b < .62 * r and a.max(1).std() < 26

def record(part, first, last):
    label = lambda im: np.asarray(im.crop(PAGE).convert('L')).astype(int)
    for p in range(first, last + 1):
        im = grab()
        for _ in range(20):
            if not any(map(not_loaded, tiles(im))): break
            time.sleep(.6); im = grab()
        shots = [im, grab(), grab()]  # three: glitter and blinking stars differ between them
        for i, s in enumerate(shots): s.save(f'{TMP}/{part}_{p:02}_{i}.png', compress_level=1)
        title, page = read(shots[-1], HEAD, PAGE); print(p, title, page, flush=True)
        if '最愛' not in title: raise Stop('not the 最愛 card list')
        if p == last: break
        old = label(shots[-1]); tap(860, 650)
        for _ in range(10):
            time.sleep(.3)
            if np.abs(label(grab()) - old).mean() > 2: break
        else: raise Stop('the page did not turn')
        time.sleep(.7)

def vault(n):
    menu = {1: 1177, 2: 1082, 3: 988, 4: 894}; im = grab()  # the menu opens over the cards: be sure it is there before tapping
    if '最愛' not in read(im, HEAD)[0] or '保管庫' not in read(im, (330, 1250, 540, 1300))[0]: raise Stop('open a vault tab first')
    tap(537, 1277); time.sleep(1.2); seen = read(grab(), *[(335, y - 32, 575, y + 32) for y in menu.values()])
    if not all(re.search('保管|管庫|庫', s) for s in seen): raise Stop(f'the vault menu is not open: {seen}')
    tap(452, menu[n])
    for _ in range(25):
        time.sleep(1); tab, count, busy = read(grab(), (330, 1245, 560, 1305), (60, 1130, 290, 1165), (60, 1380, 420, 1480), scale=3)
        if str(n) in tab and '連' not in busy and re.search(r'\d+\D\s*\d{3}', count): print(tab, count); return
    raise Stop('the vault did not open')

# ---------- pictures -> cards ----------
def load(part, count):
    def page(f):
        shots = [[np.asarray(t) for t in tiles(Image.open(f[:-5] + f'{i}.png').convert('RGB'))] for i in range(3)]
        return [np.min([s[n] for s in shots if not not_loaded(s[n])] or [s[n] for s in shots], 0) for n in range(30)]
    files = sorted(glob.glob(f'{TMP}/{part}_[0-9][0-9]_2.png'))
    if len(files) != -(-count // 30): raise Stop(f'{part}: {len(files)} pages recorded, {count} cards need {-(-count // 30)}')
    with ThreadPoolExecutor(8) as ex: return [t for p in ex.map(page, files) for t in p][:count]

def mask(*cuts):
    m = np.ones((32, 32), bool)
    for c in cuts: m[c] = False
    return m
S = np.s_
ART = mask(S[:9], S[24:], S[20:, 20:], S[:, :3], S[:, 28:]); FIT = mask(S[:9, 9:], S[24:, :], S[20:, 20:], S[:, :2], S[:, 30:], S[:2])
EDGE = np.zeros((32, 32), bool); EDGE[1:9, 1:9] = EDGE[9:22, :2] = True; EDGE_RANK = EDGE.copy(); EDGE_RANK[22:31, 21:31] = True  # orbs + frame (+ rank emblem, under the star on favourites)
def unit(a, m): v = np.asarray(a, np.float32)[:, m].reshape(len(a), -1); v = v - v.mean(1, keepdims=True); return v / (np.linalg.norm(v, axis=1, keepdims=True) + 1e-6)

class Cards:
    def __init__(s):
        s.m = Matcher(); s.icons = np.load(INDEX)['feats']; s.names = [{s.m.cards[k]['name'] for k in ids} for ids in s.m.ids]; s.none = ~np.array([bool(i) for i in s.m.ids]); s.dim = None

    def first_guess(s, x, fav):
        """The phone changes the colours, and favourites are darkened unevenly: learn screen = k*icon + c per pixel from the sure matches and repeat."""
        A = x.reshape(len(x), -1).astype(np.float32); F = s.icons.reshape(len(s.icons), -1).astype(np.float32)
        z = lambda a, mu, sd: unit(((a - mu) / (sd + 3)).reshape(len(a), 32, 32, 3), FIT)
        score = z(A, np.median(A, 0), A.std(0)) @ z(F, F.mean(0), F.std(0)).T if fav else _unit(x) @ s.m.f.T; known = s.dim if fav else None
        for it in range(5):
            score[:, s.none] = -9e9; o = np.argsort(-score, 1)[:, :40]; j = o[:, 0]; r = np.arange(len(A))
            if it == 4 or (known and it == 1): return j
            if not known:
                lead = np.array([next((score[i, j[i]] - score[i, k] for k in o[i] if not s.names[k] & s.names[j[i]]), 99) for i in r]); good = lead > np.median(lead) * (1 if it == 0 else .5)
                B, G = F[j[good]], A[good]; w = np.ones(len(B))
                for _ in range(3):  # robust line fit
                    W = w[:, None]; n = w.sum(); mb, mg = (W * B).sum(0) / n, (W * G).sum(0) / n; k = ((W * (B - mb) * (G - mg)).sum(0) + 200) / ((W * (B - mb) ** 2).sum(0) + 400); c = mg - k * mb
                    R = np.abs(G - k * B - c); e = (R / (np.median(R, 0) + 4)).clip(0, 6).mean(1); w = 1 / (1 + np.exp(4 * (e - 1.6)))
                q = 1 / ((np.median(R, 0) * 1.5) ** 2 + (9 if fav else 60)); dim = (k, c, q)
            else: dim = known
            k, c, q = dim; P = k * F + c; score = -(((A ** 2) @ q)[:, None] - 2 * (A * q) @ P.T + ((P ** 2) @ q)[None]) / A.shape[1]
            if fav and it == 3: s.dim = dim

    def light(s, a):
        k, c = (np.stack([np.asarray(Image.fromarray(v.reshape(32, 32, 3)[:, :, q].astype(np.float32)).resize((136, 136), Image.BILINEAR)) for q in range(3)], 2) for v in s.dim[:2])
        return ((a - c) / np.maximum(k, .1)).clip(0, 255).astype(np.uint8)

    def match(s, arts):
        """-> [(ids or None, favourite?, sure without a look?, best icon)]"""
        fav = np.array([np.percentile(a[2:26, 2:26].max(2), 75) < 150 for a in arts])  # brightness of the attribute orb
        x = np.array([feat(Image.fromarray(a)) for a in arts]); guess = np.zeros(len(arts), int)
        guess[~fav] = s.first_guess(x[~fav], False); trust = np.ones(len(arts), bool)
        if fav.sum() >= 60 or (s.dim and fav.any()): guess[fav] = s.first_guess(x[fav], True)
        elif fav.any(): trust[fav] = False  # too few favourites to learn the darkening from: list "main" first
        im = [Image.fromarray(s.light(a) if f and s.dim else a) for a, f in zip(arts, fav)]; F = unit(s.icons, ART).T
        def best_at(scale):  # the wiki crops its icons at different scales
            best = np.full((len(im), len(s.icons)), -1, np.float32); w = 136 * scale
            for dx in (-14, -7, 0, 7, 14):
                for dy in (-14, -7, 0, 7, 14):
                    box_ = (w / 64, 0, 68 + dx - w / 2, 0, w / 64, 68 + dy - w / 2)
                    np.maximum(best, unit([np.asarray(t.transform((64, 64), Image.AFFINE, box_, Image.BILINEAR).resize((32, 32), Image.BOX)) for t in im], ART) @ F, out=best)
            return best
        with ThreadPoolExecutor(3) as ex: art = np.max(list(ex.map(best_at, (.76, .82, .88, .94, 1, 1.07, 1.15, 1.24, 1.33))), 0)
        art[:, s.none] = -1; X = np.array([feat(t) for t in im]); total = art + .25 * np.where(fav[:, None], unit(X, EDGE) @ unit(s.icons, EDGE).T, unit(X, EDGE_RANK) @ unit(s.icons, EDGE_RANK).T); out = []
        for i, t in enumerate(total):
            o = np.argsort(-t)[:60]; j = o[0]; a = art[i, j]; lead = next((t[j] - t[k] for k in o if not s.names[k] & s.names[j]), 1); same = trust[i] and bool(s.names[j] & s.names[guess[i]])
            ids = list(dict.fromkeys(q for k in o if t[k] >= t[j] - .015 for q in s.m.ids[k])); nm = s.m.cards[ids[0]]['name']
            ids.sort(key=lambda q: s.m.cards[q]['name'] != nm); out.append((ids, bool(fav[i]), accept(a, lead, same, fav[i]), same, int(j)))
        return out, im

def accept(art, lead, same, fav): return bool((same and art >= .62) or (lead >= .05 and art >= (.72 if fav else .82)) or (art >= .88 and lead >= .01))
def custom(a):
    """The green 自訂 corner ribbon of a self-made card."""
    r, g, b = np.moveaxis(a[96:122, 4:26].astype(int).reshape(-1, 3), 1, 0); return ((g > 1.6 * r) & (g > 1.6 * b) & (g > 35)).mean() > .3
def pos(i): return f'{i // 30 + 1}-{i % 30 + 1}'

def sheet(path, c, im, rows):
    o = Image.new('RGB', (1800, 160 * (-(-len(rows) // 20) or 1))); d = ImageDraw.Draw(o)
    for n, (i, j) in enumerate(rows): x, y = n % 20 * 90, n // 20 * 160; o.paste(im[i].resize((78, 78)), (x, y)); o.paste(Image.fromarray(c.icons[j]).resize((70, 70)), (x, y + 79)); d.text((x + 30, y + 149), pos(i), fill='white')
    o.save(path)

def make_list(out, parts):
    os.makedirs(out, exist_ok=True); eye = collections.defaultdict(dict); p = os.path.join(out, 'eye.txt')
    if os.path.exists(p):
        for l in open(p, encoding='utf-8'):
            if w := l.split(): eye[w[0]].update({q: w[1] == 'ok' for q in w[2:]})
    for f in glob.glob(os.path.join(glob.escape(out), 'unknown_cards_*.png')): os.remove(f)
    c = Cards(); groups = {}
    for part, count in parts:
        arts = load(part, count); got, im = c.match(arts); where = '持有卡片' if part == 'main' else '保管庫' + part[1:]; tally = collections.Counter()
        for i, (ids, fav, ok, *_) in enumerate(got):
            own = part == 'main' and custom(arts[i]); ok = eye[part].get(pos(i), ok) and not own
            if not ok: Image.fromarray(arts[i]).save(os.path.join(out, f'unknown_cards_{part}-{pos(i)}.png')); ids = [f'?{part}-{pos(i)}']
            tally['自訂卡' if own else 'ok' if ok else '?'] += 1; groups.setdefault((tuple(ids), where, '★' if fav else '', '自訂卡' if own else ''), []).append(pos(i))
        sheet(f'{TMP}/sheet_{part}_unknown.png', c, im, [(i, g[4]) for i, g in enumerate(got) if not g[2]]); sheet(f'{TMP}/sheet_{part}_disputed.png', c, im, [(i, g[4]) for i, g in enumerate(got) if g[2] and not g[3]])
        print(where, len(arts), dict(tally), flush=True)
    with open(os.path.join(out, 'cards.tsv'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('\t'.join('id count name attr race rank cost hp atk where pos fav note AS AS2 SS SS2 same_icon'.split()) + '\n')
        for (ids, where, fav, note), ps in groups.items():
            k = c.m.cards.get(ids[0], {}); L = str(k.get('rank', '')).startswith('L')
            f.write('\t'.join(str(x) for x in [ids[0], len(ps), k.get('name', '?'), '/'.join(filter(None, [k.get('attr'), k.get('attr2')])), k.get('race', ''), k.get('rank', ''), k.get('cost', ''), k.get('hp', ''), k.get('atk', ''), where, ' '.join(ps), fav, note,
                box.skill('as', k.get('as')), box.skill('as2', k.get('as2')) if L else '', box.skill('ss', k.get('ss')), box.skill('ss2', k.get('ss2')) if L else '', ' '.join(ids[1:])]) + '\n')
    print(sum(map(len, groups.values())), 'cards ->', os.path.join(out, 'cards.tsv'))

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8'); a = sys.argv[1:]
    if '--serial' in a: i = a.index('--serial'); SERIAL = ['-s', a[i + 1]]; del a[i:i + 2]
    if a[:1] == ['record'] and len(a) == 4: record(a[1], int(a[2]), int(a[3]))
    elif a[:1] == ['vault'] and len(a) == 2: vault(int(a[1]))
    elif a[:2] == ['list', '--acct'] and len(a) > 3: make_list(os.path.join(box.ROOT, 'box', a[2]), [(k, int(v)) for k, v in (x.split('=') for x in a[3:])])
    else: sys.exit(__doc__)
