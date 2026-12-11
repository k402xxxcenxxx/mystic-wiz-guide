"""Damage-log screenshots -> TSV.

python dlog.py OUT.tsv SHOT1.png [SHOT2.png ...]
Shots: the in-battle 傷害LOG / result 傷害履歷 with groups expanded (詳細), scrolled top->bottom, in order.
Columns: shot, battle (第N戰), turn (M回合), group (我方敵人...), type (AS傷害...), value, ally, enemy, color.
ally/enemy are icon cluster ids (a1.., e1..) shared across all shots of one run; one crop per id is saved
next to OUT as OUT_icons/<id>.png so a person can map ids to slots once. color = hue of the attribute badge
left of the type label (red=火 blue=水 yellow=雷; dual-attribute hits are one row per attribute).
Rows repeated across overlapping shots are dropped.
"""
import json, os, re, subprocess, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TYPE = re.compile(r'(AS|SS)?(傷害|回復)|自傷|潛在')
NUM = re.compile(r'^[\d,，.]+$')
ALLY_X, ENEMY_X, ICON_W = (162, 243), (274, 355), 81  # measured on 900x1600 (detail row)


def ocr(paths):
    out = subprocess.run(['powershell', '-NoProfile', '-File', os.path.join(HERE, 'ocr.ps1'), *paths],
                         capture_output=True, text=True, encoding='utf-8').stdout
    return [r['lines'] for r in json.loads(out)]


def hue(px):
    """Name the colour of the saturated pixels in an RGB block."""
    px = px.reshape(-1, 3).astype(int)
    px = px[(px.max(1) - px.min(1)) > 60]
    if len(px) < 10:
        return 'white'
    r, g, b = px.mean(0)
    if r > 150 and g > 150 and b < 120: return 'yellow'
    if r > g and r > b: return 'red' if g < 120 else 'orange'
    if b > r and b > g: return 'blue'
    if g > r and g > b: return 'green'
    return f'{int(r)},{int(g)},{int(b)}'


class Icons:
    def __init__(self, prefix, outdir):
        self.prefix, self.outdir, self.refs = prefix, outdir, []

    def id(self, crop):
        v = np.asarray(crop.convert('L').resize((12, 12)), dtype=float)
        for i, r in enumerate(self.refs):
            if np.abs(v - r).mean() < 12:
                return f'{self.prefix}{i + 1}'
        self.refs.append(v)
        name = f'{self.prefix}{len(self.refs)}'
        crop.save(os.path.join(self.outdir, name + '.png'))
        return name


def parse(lines, im, allies, enemies, ctx=('', '', ''), ctx_out=None):
    """One shot -> (rows, ctx). Header lines set battle/turn/group for the rows under them; ctx carries them
    over from the previous shot, whose last group usually continues at the top of the next one."""
    a = np.asarray(im.convert('RGB'))
    lines = sorted(lines, key=lambda l: l['y'])
    battle, turn, group = ctx
    ctx_out = ctx_out if ctx_out is not None else {}
    rows = []
    for i, l in enumerate(lines):
        t = re.sub(r'^[^A-Za-z\u4e00-\u9fff]+', '', l['text'].replace(' ', ''))  # the attribute badge OCRs as a leading 0/O
        t = re.sub(r'^[0O]+(?=AS|SS)', '', t)
        if m := re.match(r'第(\d+)戰(\d+)回合', t):
            battle, turn = m.groups()
            continue
        if m := re.fullmatch(r'第(\d+)戰', t):
            battle = m.group(1)
            continue
        if '合計' in t:
            group = t.split(':')[0]
            tot = next((v for v in lines[i + 1:i + 4] if NUM.match(v['text'].replace(' ', '')) and 0 < v['y'] - l['y'] < 80), None)
            if tot and 'totals' in ctx_out:
                ctx_out['totals'][(battle, turn, group)] = int(re.sub(r'\D', '', tot['text']))
            continue
        if not (TYPE.search(t) and l['x'] > 300 and len(t) <= 8):
            continue
        # value: the next numeric line just below the type label in the same column
        val = next((v for v in lines[i + 1:i + 4] if NUM.match(v['text'].replace(' ', ''))
                    and 0 < v['y'] - l['y'] < 80 and abs(v['x'] + v['w'] / 2 - l['x'] - l['w'] / 2) < 80), None)
        if not val:
            continue
        y0 = l['y'] - 5
        if y0 + ICON_W > im.height:
            continue  # row cut off at the bottom; the next shot has it
        rows.append(dict(battle=battle, turn=turn, group=group, type=t,
                         value=int(re.sub(r'\D', '', val['text'])),
                         ally=allies.id(im.crop((ALLY_X[0], y0, ALLY_X[1], y0 + ICON_W))),
                         enemy=enemies.id(im.crop((ENEMY_X[0], y0, ENEMY_X[1], y0 + ICON_W))),
                         color=hue(a[l['y'] - 5:l['y'] + 35, 365:405])))  # attribute badge left of the type label
    return rows, (battle, turn, group)


def merge(prev, new):
    """Append new rows, skipping the longest prefix of new that repeats the tail of prev."""
    key = lambda r: tuple(r[k] for k in ('battle', 'turn', 'type', 'value', 'ally', 'enemy'))
    for n in range(min(len(prev), len(new)), 0, -1):
        if [key(r) for r in prev[-n:]] == [key(r) for r in new[:n]]:
            return prev + new[n:]
    return prev + new


def main(out, shots):
    icondir = os.path.splitext(out)[0] + '_icons'
    os.makedirs(icondir, exist_ok=True)
    allies, enemies = Icons('a', icondir), Icons('e', icondir)
    rows, ctx, seen = [], ('', '', ''), {'totals': {}}
    for path, lines in zip(shots, ocr(shots)):
        rs, ctx = parse(lines, Image.open(path), allies, enemies, ctx, seen)
        for r in rs:
            r['shot'] = os.path.basename(path)
        rows = merge(rows, rs)
    cols = ['shot', 'battle', 'turn', 'group', 'type', 'value', 'ally', 'enemy', 'color']
    with open(out, 'w', encoding='utf-8', newline='') as f:
        f.write('\t'.join(cols) + '\n')
        for r in rows:
            f.write('\t'.join(str(r[c]) for c in cols) + '\n')
    for (b, t, g), want in seen['totals'].items():  # rows must add up to the game's own group total
        got = sum(r['value'] for r in rows if (r['battle'], r['turn'], r['group']) == (b, t, g))
        if got and got != want:
            print(f'CHECK 第{b}戰{t}回合 {g}: rows sum {got} != total {want} (row missed or misread)')
    print(f'{out}: {len(rows)} rows, {len(allies.refs)} ally icons, {len(enemies.refs)} enemy icons -> {icondir}')


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2:])
