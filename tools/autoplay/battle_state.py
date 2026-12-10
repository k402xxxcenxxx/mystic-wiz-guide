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
NAME_BOX = (100, 315, 800, 395)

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

def read_panel_image(path):
    from PIL import Image
    im = Image.open(path); ps = []
    for k, box in (('n', NAME_BOX), ('a', STAT_BOX), ('b', SKILL_BOX)):
        p = os.path.join(TMP, f'bs_{k}.png'); im.crop(box).save(p); ps.append(p)
    return parse_panel(*ocr(ps))

def enemy_bars(path):
    """Green HP bars of enemies -> [ratio]. Bar = green run + empty remainder up to the red border."""
    import numpy as np
    from PIL import Image
    a = np.asarray(Image.open(path).convert('RGB')).astype(int)
    best = []
    for y in range(555, 600, 3):
        r = a[y]; g = (r[:, 1] > 140) & (r[:, 0] < 130) & (r[:, 2] < 110)
        runs, x = [], 0
        while x < len(g):
            if g[x]:
                s0 = x
                while x < len(g) and g[x]: x += 1
                if x - s0 > 3:
                    e = x  # bar ends at its dark-red border pixel, e.g. (66,0,0)
                    while e < min(len(g), x + 400) and not (r[e, 0] > 40 and r[e, 1] < 25 and r[e, 2] < 25): e += 1
                    if e < len(g) and e < x + 400: runs.append((s0, x, e))
            x += 1
        best += [t for t in runs if t[2] - t[0] > 60]
    bars = {}  # group runs from all scanned rows by their border x; keep widest green
    for s, x, e in best:
        k = next((k for k in bars if abs(k - e) < 6), e)
        s0, x0 = bars.get(k, (s, x)); bars[k] = (min(s0, s), max(x0, x))
    return [round((x - s) / (e - s), 3) for e, (s, x) in sorted(bars.items(), key=lambda t: t[1][0])]

AS_TAB = (453, 805)

def read_state(battle=None, with_as=False):
    from PIL import Image
    f = os.path.join(TMP, 'bs_field.png'); shot(f)
    state = {'allies': {}, 'enemies': [{'hpRatio': r} for r in enemy_bars(f)]}
    for i, x in enumerate(SPIRIT_X):
        tap(x, SPIRIT_Y); time.sleep(1.0)
        p = os.path.join(TMP, f'bs_p{i + 1}.png'); shot(p)
        s = read_panel_image(p)
        if with_as:  # AS tab text (once per battle is enough; adds ~2 s per spirit)
            tap(*AS_TAB); time.sleep(0.8); pa = os.path.join(TMP, f'bs_p{i + 1}_as.png'); shot(pa)
            from PIL import Image
            q = os.path.join(TMP, 'bs_asb.png'); Image.open(pa).crop(SKILL_BOX).save(q)
            s['as'] = [l['text'] for l in sorted(ocr([q])[0], key=lambda l: (l['y'], l['x']))]
        tap(*CLOSE); time.sleep(0.6)
        state['allies'][s.pop('name') or f'#{i + 1}'] = s
    return {'battle': battle, 'note': f'read from screen {time.strftime("%F %T")}', 'state': state}

if __name__ == '__main__':
    arg = lambda k: next((a.split('=', 1)[1] for a in sys.argv if a.startswith(f'--{k}=')), None)
    if arg('offline'):
        out = {n: read_panel_image(os.path.join(TMP, n + '.png')) for n in arg('offline').split(',')}
        out['enemies'] = enemy_bars(os.path.join(TMP, 'field.png'))
    else:
        out = read_state(int(arg('battle')) if arg('battle') else None, '--as' in sys.argv)
    js = json.dumps(out, ensure_ascii=False, indent=1)
    if arg('out'):
        open(arg('out'), 'w', encoding='utf-8').write(js)
        if not arg('offline'):  # keep the field shot next to the JSON (evidence for HP-bar reads)
            import shutil; shutil.copy(os.path.join(TMP, 'bs_field.png'), os.path.splitext(arg('out'))[0] + '.png')
    print(js)
