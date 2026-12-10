"""Damage numbers from a screen recording (a.sh rec PREFIX ... -> %TEMP%/wiz/PREFIX_NNN.png at 10 fps).
usage: python dmg.py PREFIX [--json]
The big red number over each enemy is that enemy's running total for the turn; each time it goes up the
increase is one event, in time order (spirits attack left to right, so events follow the firing order).
shortcut: Windows OCR on a red-pixel mask, a value must hold 3 frames to count; attacker is not detected
(the attack art covers the party row) and per-hit small numbers of 連擊 are not read."""
import glob, json, os, re, sys
import numpy as np
from PIL import Image, ImageOps
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from quiz import TMP, ocr

BAND = (380, 560)        # y range of the red totals (over the enemy cards' lower half)

def red_mask(a):
    return (a[..., 0] > 140) & (a[..., 1] < 90) & (a[..., 2] < 80)

def groups(m):
    """x ranges of separate numbers: columns with red, split on gaps > 45 px (a leading "1" sits ~30 px off; numbers are >55 px apart); drop specks."""
    cols = np.where(m.sum(axis=0) >= 2)[0]
    if not len(cols): return []
    out = []
    for seg in np.split(cols, np.where(np.diff(cols) > 45)[0] + 1):
        if seg[-1] - seg[0] >= 40 and m[:, seg[0]:seg[-1] + 1].sum() > 400: out.append((int(seg[0]), int(seg[-1])))
    return out

def parse(t):
    t = t.translate(str.maketrans('OoDQIl|SZ', '000011152')).replace(',', '').replace(' ', '')
    m = re.search(r'(\d+(?:\.\d)?)萬', t)
    if m: return round(float(m[1]) * 10000), True     # rounded display
    m = re.search(r'\d{2,7}', t)
    return (int(m[0]), False) if m else (None, False)

def read(prefix):
    files = sorted(glob.glob(os.path.join(TMP, f'{prefix}_[0-9][0-9][0-9].png')))
    arrs = [np.asarray(Image.open(f).convert('RGB')) for f in files]
    crops = []; meta = []
    for i, a in enumerate(arrs):
        m = red_mask(a[BAND[0]:BAND[1]].astype(int))
        for x0, x1 in groups(m):
            p = os.path.join(TMP, f'dg_{i:03d}_{x0}.png')
            ImageOps.expand(Image.fromarray(np.where(m[:, x0:x1 + 1], 0, 255).astype('uint8')), 20, 255).save(p)  # OCR drops edge digits without a margin
            crops.append(p); meta.append((i, (x0 + x1) // 2))
    reads = ocr(crops) if crops else []
    for p in crops: os.remove(p)
    seen = {}  # frame -> [(x, value, rounded)]
    for (i, x), r in zip(meta, reads):
        v, rnd = parse(''.join(l['text'] for l in r))
        if v: seen.setdefault(i, []).append((x, v, rnd))
    events, last = [], {}
    for i in sorted(seen):
        for x, v, rnd in seen[i]:
            k = next((k for k in last if abs(k - x) < 120), x)
            # numbers fade/scale in: count a value only once it holds for 3 frames
            stable = all(any(abs(px - x) < 60 and pv == v for px, pv, _ in seen.get(j, ())) for j in (i - 1, i - 2))
            if stable and v > last.get(k, 0):
                events.append(dict(frame=i, x=x, total=v, dealt=v - last.get(k, 0), rounded=rnd))
                last[k] = v
    return events

assert parse('5600') == (5600, False) and parse('1.2萬') == (12000, True) and parse('x') == (None, False)

if __name__ == '__main__':
    ev = read(sys.argv[1])
    if '--json' in sys.argv: print(json.dumps(ev, ensure_ascii=False))
    else:
        for e in ev: print(f"frame {e['frame']:3d}  x={e['x']:3d}  +{e['dealt']}{'~' if e['rounded'] else ''}  (total {e['total']})")
