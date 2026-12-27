"""Read the battle state from the screen -> JSON shaped like sim/cli.js --start.
usage: python battle_state.py [--battle=N] [--out=FILE] [--as]   (game must be on the genre-select screen)
       python battle_state.py --offline=p1_ss,p2_ss,...    (parse saved full-res screenshots in %TEMP%/wiz)
Spirit stats come from each spirit's detail panel (exact numbers). Enemy HP is only a bar on screen,
so enemies get a ratio. shortcut: attack-turn digits and chain are not read (Windows OCR can't read a
lone digit); add digit templates if they become needed."""
import json, os, re, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from quiz import ADB, TMP, ocr, shot

SPIRIT_X = [113, 283, 450, 617, 783]; SPIRIT_Y = 842   # full-res centres of my 5 spirits
CLOSE = (70, 305)
STAT_BOX = (190, 370, 820, 750)    # HP / ATK / 效果 (panel shifts up ~20px for long SS text; box covers both)
SKILL_BOX = (60, 830, 880, 1250)   # SS1 + SS2 text
NAME_BOX = (100, 321, 800, 389)

def tap(x, y): subprocess.run([ADB, 'shell', 'input', 'tap', str(x), str(y)])

def parse_panel(name_lines, stat_lines, skill_lines):
    txt = lambda ls: [l['text'] for l in sorted(ls, key=lambda l: (l['y'], l['x']))]
    s = {'name': ''.join(txt(name_lines)).strip()}
    st = txt(stat_lines)
    for i, t in enumerate(st):
        m = re.search(r'(\d+)\s*/\s*(\d+)', t)
        if m:
            s['hp'], s['maxHp'] = int(m[1]), int(m[2])
            for t2 in st[i + 1:]:
                if re.fullmatch(r'\d+', t2.strip()): s['atk'] = int(t2); break
            break
    eff = []
    for t in st:
        if re.search(r'\d+\s*/\s*\d+', t) or re.fullmatch(r'\d+', t.strip()): continue
        if eff and re.search(r'[、，,(（]$', eff[-1]): eff[-1] += t  # OCR wraps one status over 2 lines
        else: eff.append(t)
    s['effects'] = eff
    # SS blocks start at "<name>"; each has "還需要答對N題…（所需答對數M題）" or "可以發動（所需答對數M題）"
    skills = []
    for t in txt(skill_lines):
        if t.startswith('<') or t.startswith('＜'): skills.append({'name': t.strip('<>＜＞'), 'text': ''})
        elif skills: skills[-1]['text'] += t
    for sk in skills:
        m = re.search(r'所需答對數\s*(\d+)', sk['text']); sk['cd'] = int(m[1]) if m else None
        m = re.search(r'還需要答對\s*(\d+)\s*題', sk['text'])
        sk['remaining'] = int(m[1]) if m else (0 if '可以發動' in sk['text'] else None)
    s['skills'] = skills
    # charge = answers banked toward SS; SS2 line is exact even when SS1 is already ready
    for sk in reversed(skills):
        if sk['cd'] is not None and sk['remaining'] is not None and sk['remaining'] > 0:
            s['charge'] = sk['cd'] - sk['remaining']; break
    return s

def panel_dy(im):
    """Vertical offset of the detail panel vs. the usual layout, from the orange close button at x=70.
    Cards without an SS get a shorter panel that sits ~100 px lower (2026-12-10, 火之半人馬)."""
    import numpy as np
    a = np.asarray(im.convert('RGB')).astype(int)[0:700, 30:60]  # left of the white cross; the button is 60-125 rows of orange, a window's gold frame only a few
    r = np.flatnonzero(((a[..., 0] > 200) & (a[..., 1] > 90) & (a[..., 1] < 215) & (a[..., 2] < 90)).mean(axis=1) > 0.45)
    run = next((x for x in np.split(r, np.flatnonzero(np.diff(r) > 30) + 1) if len(x) and 60 <= x[-1] - x[0] <= 125), None)
    return int(run[0] + run[-1]) // 2 - CLOSE[1] if run is not None else 0

def read_panel_image(path):
    from PIL import Image
    im = Image.open(path); ps = []; dy = panel_dy(im)
    for k, (x0, y0, x1, y1) in (('n', NAME_BOX), ('a', STAT_BOX), ('b', SKILL_BOX)):
        p = os.path.join(TMP, f'bs_{k}.png'); im.crop((x0, y0 + dy, x1, min(im.height, 1395 + dy) if k == 'b' else y1 + dy)).save(p); ps.append(p)  # a panel that starts higher (long scrolling SS text) also ends lower
    s = parse_panel(*ocr(ps)); s['_dy'] = dy
    return s

BAR_W = 224  # full enemy HP bar width in px (same for 1/2/3-enemy layouts, measured 2026-12-10)

def enemy_bars(path):
    """Green enemy HP bars on rows y≈578-586 -> [ratio], left to right.
    shortcut: ratio = green length / fixed BAR_W; a bar under ~5% reads as gone. Re-measure BAR_W if the layout changes."""
    import numpy as np
    from PIL import Image
    a = np.asarray(Image.open(path).convert('RGB')).astype(int)
    bars = {}  # start x -> longest green run seen
    for y in range(578, 588, 2):
        r = a[y]; xs = np.where((r[:, 1] > 140) & (r[:, 0] < 130) & (r[:, 2] < 110))[0]
        if not len(xs): continue
        for seg in np.split(xs, np.where(np.diff(xs) > 2)[0] + 1):
            if len(seg) < 12: continue  # circle edges / sparkles
            k = next((k for k in bars if abs(k - seg[0]) < 8), int(seg[0]))
            bars[k] = max(bars.get(k, 0), int(seg[-1] - seg[0] + 1))
    return [round(min(1.0, w / BAR_W), 3) for _, w in sorted(bars.items())]

# Enemy attribute orb at each enemy card's top-left (full-res boxes measured 2026-12-11, sim/runs/validate/enemy_attr_icons.txt).
ICON_BOX = {1: [(318, 190, 395, 262)], 2: [(105, 190, 185, 262), (527, 186, 607, 258)],
            3: [(8, 188, 92, 262), (313, 190, 397, 264), (622, 190, 706, 264)]}
ATTR_OF = {'R': '火', 'B': '水', 'Y': '雷', 'P': '闇', 'W': '光'}

def _colors(px):
    import colorsys
    c = {}
    for r, g, b in px.reshape(-1, 3) / 255.0:
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        if v > 0.85 and s < 0.2: k = 'W'
        elif s < 0.35 or v < 0.35: continue
        else:
            h *= 360; k = 'R' if h < 25 or h > 340 else 'Y' if h < 70 else 'G' if h < 170 else 'B' if h < 250 else 'P'
        c[k] = c.get(k, 0) + 1
    return c

def enemy_attrs(path, n):
    """Attribute orb -> '雷' or '雷/水' per enemy, left to right. Left half of the orb = main, right half = sub.
    shortcut: thresholds fitted on main-雷 orbs only (tower 2/3/7) and shield glow can hide an orb; re-check on other mains."""
    import numpy as np
    from PIL import Image
    if n not in ICON_BOX: return [None] * n
    a = np.asarray(Image.open(path).convert('RGB'))
    out = []
    for x0, y0, x1, y1 in ICON_BOX[n]:
        xm, c, r = (x0 + x1) // 2, (y0 + y1) // 2, (x1 - x0) // 2 - 16
        L = {k: v for k, v in _colors(a[c - r:c + r, xm - r:xm - 2]).items() if k in ATTR_OF}
        R = {k: v for k, v in _colors(a[c - r:c + r, xm + 2:xm + r]).items() if k in ATTR_OF}
        main = max(L, key=L.get) if L else None
        sub = max((k for k in R if k != main and R[k] >= 100), key=R.get, default=None)
        out.append('/'.join(ATTR_OF[k] for k in (main, sub) if k))
    return out

AS_TAB = (453, 805)

def read_state(battle=None, with_as=False):
    from PIL import Image
    f = os.path.join(TMP, 'bs_field.png'); shot(f)
    bars = enemy_bars(f)
    state = {'allies': {}, 'enemies': [{'hpRatio': r, 'attr': a} for r, a in zip(bars, enemy_attrs(f, len(bars)))]}
    for i, x in enumerate(SPIRIT_X):
        tap(x, SPIRIT_Y); time.sleep(1.0)
        p = os.path.join(TMP, f'bs_p{i + 1}.png'); shot(p)
        s = read_panel_image(p)
        if with_as:  # AS tab text (once per battle is enough; adds ~2 s per spirit)
            dy = s['_dy']; tap(AS_TAB[0], AS_TAB[1] + dy); time.sleep(0.8); pa = os.path.join(TMP, f'bs_p{i + 1}_as.png'); shot(pa)
            x0, y0, x1, y1 = SKILL_BOX
            q = os.path.join(TMP, 'bs_asb.png'); Image.open(pa).crop((x0, y0 + dy, x1, y1 + dy)).save(q)
            s['as'] = [l['text'] for l in sorted(ocr([q])[0], key=lambda l: (l['y'], l['x']))]
        tap(CLOSE[0], CLOSE[1] + s.pop('_dy')); time.sleep(0.6)
        name = s.pop('name') or f'#{i + 1}'
        state['allies'][name if name not in state['allies'] else f'{name}#{i + 1}'] = s  # same card twice (tower 7)
    return {'battle': battle, 'note': f'read from screen {time.strftime("%F %T")}', 'state': state}

if __name__ == '__main__':
    arg = lambda k: next((a.split('=', 1)[1] for a in sys.argv if a.startswith(f'--{k}=')), None)
    if arg('offline'):
        out = {n: read_panel_image(os.path.join(TMP, n + '.png')) for n in arg('offline').split(',')}  # keeps _dy for checking
        out['enemies'] = enemy_bars(os.path.join(TMP, 'field.png'))
    else:
        out = read_state(arg('battle'), '--as' in sys.argv)
    js = json.dumps(out, ensure_ascii=False, indent=1)
    if arg('out'):
        open(arg('out'), 'w', encoding='utf-8').write(js)
        if not arg('offline'):  # keep the field shot next to the JSON (evidence for HP-bar reads)
            import shutil; shutil.copy(os.path.join(TMP, 'bs_field.png'), os.path.splitext(arg('out'))[0] + '.png')
    print(js)
