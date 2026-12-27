"""Put a team together and check it before the stage is started.

  python team.py check TEAM [--ex 2,4]          on the stage page, only looks: the five cards and their order, EX-AS / 特殊技能 (--ex = the places that should be EX-AS), 自動, 幫手, 魔力
  python team.py find TEAM                      where your copies are: page-place in 編組隊伍 (15 a page, sorted by 取得順序); needs no device
  python team.py page [N]                       in 編組隊伍: go to page N, list the 15 cards
  python team.py set TEAM --team 16 [--save]    from the stage page: opens 編輯, drags the missing cards in and puts them in order. --team = the number that must be on the screen
                                                (no other team is touched). --save = 決定, back to the stage page and check; without it nothing is stored: look, then press 決定, or 返回 and 否

TEAM = a run file of the simulator (sim/runs/x.json) or five cards from left to right with commas: a part of the name or the card's number. 飛刀@51-6 = the copy on page 51, place 6.
Crystals, awakening and the 特殊技能 / EX-AS switch are left to you: `set` prints HP and 攻擊 of each place, so that the right copy can be told from the others."""
import csv, json, os, re, sys, time
from collections import Counter
import numpy as np
import device, icons
from PIL import Image

ROOT = os.path.join(device.HERE, '..', '..')
# places (900x1600), measured on both screens: first tile's left, top, pitch, size; middle of the first card of the team, pitch
if device.PHONE: STAGE, EDIT, AUTO, SLOT, GRID, NEXT, PAGE, WHEEL, GO, DECIDE, BACK, TITLE = (22, 1393, 143.7, 138), (523, 1352), 1249, (131, 210, 159.4), (64, 595, 158.3, 141), (868, 828), (450, 1121), 680, (581, 981), (692, 503), (150, 503), (56, 38, 335, 90)
else: STAGE, EDIT, AUTO, SLOT, GRID, NEXT, PAGE, WHEEL, GO, DECIDE, BACK, TITLE = (30, 1443, 142, 134), (523, 1402), 1301, (138, 278, 156.3), (70, 657, 156, 139), (862, 888), (450, 1174), 740, (580, 1036), (690, 568), (145, 568), (66, 108, 340, 160)
STEP = 100  # one figure on the page wheel
_m = None

def matcher():
    global _m; _m = _m or icons.Matcher(); return _m

def name(i): return matcher().cards.get(str(i), {}).get('name', str(i))

def owned():
    """{card number: [places in 取得順序, 1 = newest]} from box.py / phone_cards.py; the test account's list has no places."""
    f = os.path.join(ROOT, 'box', 'main' if device.PHONE else 'test', 'cards.tsv')
    if not os.path.exists(f): return {}
    at = lambda p: (lambda a, b: (a - 1) * 30 + b)(*map(int, p.split('-')))
    return {r['id']: [at(p) for p in (r.get('pos') or '').split()] for r in csv.DictReader(open(f, encoding='utf-8'), delimiter='\t') if r['where'] == '持有卡片'}

def team(arg, own):
    """-> [(set of card numbers, (page, place) or None)]"""
    if arg.endswith('.json'): return [({i for i, c in matcher().cards.items() if c['name'] == name(k['card'])} or {str(k['card'])}, None) for k in json.load(open(arg, encoding='utf-8'))['team']]  # a card has one number per 傳奇覺醒 step
    out = []; flat = lambda s: re.sub(r'[\s・‧]', '', s)
    for part in re.split('[,，、]', arg):
        part, _, at = part.strip().partition('@'); C = matcher().cards
        ids = {part} & set(C) or {i for i, c in C.items() if flat(part) and flat(part) in flat(c['name'])}; ids = ids & set(own) or ids
        if len({C[i]['name'] for i in ids}) != 1: raise SystemExit(f'「{part}」' + ('找不到' if not ids else '不只一張：' + '、'.join(f"{i} {C[i]['name']}" for i in sorted(ids, key=int)[:8])))
        out.append((ids, tuple(map(int, at.split('-'))) if at else None))
    if len(out) != 5: raise SystemExit(f'隊伍要 5 張，寫了 {len(out)} 張')
    return out

# ---- reading
def tiles(im, box, n):
    """The cards on the picture -> [(numbers with that icon, how sure)]; every tile is tried a few pixels around its place."""
    x0, y0, pitch, size = box; F = [icons.feat(im.crop((x, y, x + s, y + s))) for k in range(n) for s in (size - 4, size) for dx in (-3, 1, 5) for dy in (-3, 1, 5) for x, y in [(round(x0 + k % 5 * pitch) + dx, round(y0 + k // 5 * pitch) + dy)]]
    R = matcher().match(F); w = len(F) // n; return [max(R[k * w:k * w + w], key=lambda r: r[1])[:2] for k in range(n)]

def say(t): return name(t[0][0]) if t[1] > 0.5 and t[0] else '？'
def text(im, box, scale=2): c = im.crop(box); return ''.join(l['text'] for l in device.ocr([c.resize((c.width * scale, c.height * scale))])[0]).replace(' ', '')
def red(c): a = np.asarray(c.convert('RGB')).astype(int); return ((a[..., 0] > 110) & (a[..., 1] < 80) & (a[..., 2] < 80)).mean()

def stage_page(im):
    """What the stage page shows of the team; None on another page."""
    if '編' not in text(im, (460, EDIT[1] - 26, 590, EDIT[1] + 26)): return None
    x0, y0, p, s = STAGE; t = [im.crop((round(x0 + k * p), y0, round(x0 + k * p) + s, y0 + s)) for k in range(6)];  auto = text(im, (655, AUTO - 30, 840, AUTO + 30)).upper()
    return dict(cards=tiles(im, STAGE, 5), ex=[bool(red(c.crop((s // 2 + 4, 8, s - 6, 26))) > 0.35) for c in t[:5]], number=number_at(im, (60, EDIT[1] - 26, 460, EDIT[1] + 26)), auto='ON' in auto or '0N' in auto,
                helper=(np.asarray(t[5]).max(axis=2) < 40).mean() < 0.3, magic=next(iter(re.findall(r'魔力\D{0,2}(\d+)', text(im, (630, AUTO - 130, 860, AUTO - 60)))), None))

def problems(s, want, ex=()):
    """-> [(all right?, text)], left to right; a card that could not be read counts as wrong."""
    out = []
    for i, (t, (ids, _)) in enumerate(zip(s['cards'], want)):
        w = name(min(ids, key=int)); ok = t[1] > 0.5 and bool(ids & set(t[0])); e = i + 1 in ex
        out.append((ok and s['ex'][i] == e, f'{i + 1} ' + (w if ok else f'應為 {w}，現在是 {say(t)}') + ('' if s['ex'][i] == e else '：要切成 ' + ('EX-AS' if e else '特殊技能'))))
    return out + [(not s['auto'], '自動 ON：要先關掉' if s['auto'] else '自動 OFF'), (s['helper'], '幫手已選' if s['helper'] else '幫手還沒選'), (True, f"隊伍 {s['number']}，消耗魔力 {s['magic']}")]

def check(want, ex=()):
    s = stage_page(device.shot())
    if not s: raise SystemExit('這不是關卡頁（看不到隊伍旁的「編輯」）')
    P = problems(s, want, ex); print('\n'.join(('✓ ' if ok else '✗ ') + t for ok, t in P)); return all(ok for ok, _ in P)

# ---- the editor
def page_no(im):
    """(page, pages) from the white 51 / 120 on the page button; None = the editor is not open."""
    c = np.asarray(im.crop((PAGE[0] - 84, PAGE[1] - 24, PAGE[0] + 84, PAGE[1] + 24))).min(axis=2).astype(float)
    for low, k in ((90, 1.9), (110, 2.0)):  # white on brown -> dark on light, at the size of the team cards' figures
        m = re.fullmatch(r'(\d+)/(\d+)', figures(Image.fromarray((180 - ((c - low) * 1.2).clip(0, 90)).astype('uint8')).resize((round(168 / k), round(48 / k)), Image.LANCZOS), True))
        if m and 0 < int(m[1]) <= int(m[2]): return int(m[1]), int(m[2])

def wheels(im, w):
    """The number set on the w wheels of 分頁移動, '' = that window is not open."""
    C = [im.crop((x - 24, WHEEL - 26, x + 24, WHEEL + 26)).resize((19, 21), Image.LANCZOS) for x in (wheel(i, w) + 5 for i in range(w))]; t = [figures(c) for c in C]; return ''.join(t) if all(len(k) == 1 for k in t) else ''

def wheel(i, w): return round(450 + 114 * (i - (w - 1) / 2))

def still(secs=8):
    """The picture once the grid has stopped changing (icons are loaded one after another). The light that runs over a card touches only a part of it: the median does not see it."""
    x, y, p, s = GRID; small = lambda im: np.array([np.asarray(im.crop((round(x + k % 5 * p) + 8, round(y + k // 5 * p) + 34, round(x + k % 5 * p) + s - 40, round(y + k // 5 * p) + s - 34)).convert('L').resize((12, 10))).astype(int).ravel() for k in range(15)])
    end = time.time() + secs; a = device.shot(); same = 0
    while time.time() < end:
        time.sleep(0.15); b = device.shot(); same = same + 1 if np.median(np.abs(small(a) - small(b)), axis=1).max() < 4 else 0; a = b
        if same >= 2: break
    return a

def goto(n):
    """Turn to page n of the grid: with the arrow (next page) or with the wheels, which are read before 決定 is pressed."""
    for _ in range(4):
        im = still(); now = page_no(im)
        if not now: raise SystemExit('讀不到頁碼（不在編組隊伍？）')
        if now[0] == n: return im
        if not 1 <= n <= now[1]: raise SystemExit(f'沒有第 {n} 頁（共 {now[1]} 頁）')
        if n == now[0] + 1: device.tap(*NEXT); time.sleep(0.4); continue
        device.tap(*PAGE); time.sleep(0.7); w = len(str(now[1])); goal = str(n).zfill(w)
        for _ in range(4 * w):
            at = wheels(device.shot(), w)
            if at == goal: device.tap(*GO); time.sleep(0.6); break
            if not at: time.sleep(0.4); continue  # still turning
            i = next(i for i in range(w) if at[i] != goal[i]); d = max(-2, min(2, (int(goal[i]) - int(at[i]) + 5) % 10 - 5)); y = WHEEL - 40 * d  # the wheel is round; a longer pull lets it run on
            device.swipe(wheel(i, w), y, wheel(i, w), y + d * STEP, 500); time.sleep(0.5)
    raise SystemExit(f'翻不到第 {n} 頁')

def used(im):
    """Which of the 15 are dark (in the team already)."""
    x, y, p, s = GRID; return [np.percentile(np.asarray(im.crop((round(x + k % 5 * p) + 4, round(y + k // 5 * p) + 34, round(x + k % 5 * p) + 60, round(y + k // 5 * p) + 96)).convert('L')), 80) < 85 for k in range(15)]

def seek(ids, at, places):
    """Find a copy in the grid -> (picture, page, place 1-15, in the team already?). The saved list is older than the box: new cards push the others back, so the next pages are looked at as well."""
    now = page_no(still())
    if not now: raise SystemExit('讀不到頁碼（不在編組隊伍？）')
    pages = [at[0]] if at else list(dict.fromkeys(q for d in (0, 1, 2, -1) for p in places for q in [(p - 1) // 15 + 1 + d] if 1 <= q <= now[1])) or [(now[0] - 1 + k) % now[1] + 1 for k in range(min(now[1], 30))]  # shortcut: 30 pages without a list, more when a big box has no list
    dark = None
    for n in pages:
        im = goto(n); T = tiles(im, GRID, 15); U = used(im)
        for k, t in enumerate(T):
            if t[1] > 0.5 and ids & set(t[0]) and (not at or at[1] == k + 1):
                if not U[k]: return im, n, k + 1, False
                dark = dark or (im, n, k + 1, True)
        if at: break
    if dark: return dark
    raise SystemExit(f'在第 {"、".join(map(str, pages[:8]))} 頁找不到「{name(min(ids, key=int))}」' + (f' 第 {at[1]} 格' if at else ''))

slot = lambda i: (round(SLOT[0] + i * SLOT[2]), SLOT[1])
def art(im, i): x, y = slot(i); return np.asarray(im.crop((x - 50, y - 60, x + 50, y + 40)).convert('L').resize((25, 25))).astype(float)
def like(a, b): return float(((a - a.mean()) * (b - b.mean())).mean() / (a.std() * b.std() + 1e-6))

def moves(cur, want):
    """Drags that put the team in order: a card dropped on another place pushes the ones between along. -> [(from, to)], 0-4"""
    cur, out = list(cur), []
    for i in range(5):
        j = next(k for k in range(i, 5) if cur[k] == want[i])
        if j != i: cur.insert(i, cur.pop(j)); out.append((j, i))
    return out

def vacancies(cur, want):
    """cur = the numbers with each place's icon, want = the wanted numbers -> (what each place holds: index into want or None, wanted cards that are missing)"""
    hold, left = [None] * 5, list(range(5))
    for i, c in enumerate(cur):
        k = next((k for k in left if want[k] & set(c)), None)
        if k is not None: hold[i] = k; left.remove(k)
    return hold, left

def figures(c, slash=False):
    """The green numbers of a team card (Windows OCR silently leaves figures out). Figures are 12 wide and touch one another, only 1 stands alone.
    By brightness, not by colour: the phone's picture is compressed as a film and its colours are blurred."""
    e = (180 - np.asarray(c.convert('L')).astype(int)).clip(0, 90); on = np.append((e > 35).any(axis=0), False); cuts = np.flatnonzero(np.diff(np.r_[False, on].astype(int))); out = ''
    pic = Image.fromarray(e.astype('uint8')); unit = lambda v: (v - v.mean()) / (v.std() + 1e-6); D = {k: unit(np.array([[int(v) for v in r] for r in m], float)) for k, m in json.load(open(os.path.join(device.HERE, 'team-digits.json'))).items() if k != '/' or slash}
    for s, x in zip(cuts[::2], cuts[1::2]):
        n = max(1, round((x - s) / 12.4)); w = (x - s) / n; r = np.flatnonzero((e[:, s:x] > 35).any(axis=1))
        if x - s < 4 or not 8 <= r[-1] - r[0] <= 18: continue  # a speck, the card's frame
        for q in range(n): l = s + q * w; g = unit(np.asarray(pic.resize((14, 20), Image.BICUBIC, box=(max(0, l - 1), r[0], min(e.shape[1], l + w + 1), r[-1] + 1))).astype(float)); out += max((float((g * m).mean()), k) for k, m in D.items())[1]
    return out

def stats(im):
    """HP and 攻擊 of the five places"""
    return ['/'.join(figures(im.crop((x - 10, y + h - 13, x + 74, y + h + 13))) for h in ((133, 159) if device.PHONE else (130, 157))) for x, y in map(slot, range(5))]

def number_at(im, box):
    """The number in front of a team's name; shortcut: only teams that still have their first name 隊伍N, read the round number itself when somebody renames them."""
    return next((int(m[1]) for k in (1, 2, 3) if (m := re.match(r'(\d+)隊?伍', text(im, box, k)))), None)

def open_editor(n):
    """編輯 -> 隊伍一覽 -> 往隊伍編組 of team n -> the editor, which must show the same number."""
    device.tap(*EDIT); time.sleep(1.5); L = [(l['text'].replace(' ', ''), l['y'] + l['h'] / 2) for l in device.ocr([device.shot()])[0]]; row = next((y for t, y in L if re.fullmatch(f'隊?伍{n}', t)), None)
    if not row or not any('一覧' in t or '一覽' in t for t, _ in L): raise SystemExit(f'隊伍一覽裡看不到隊伍 {n}')
    device.tap(670, round(row) + 73); time.sleep(2.5); im = still()
    if not page_no(im) and (time.sleep(2) or not page_no(im := still())): raise SystemExit('編輯頁沒開')
    if number_at(im, TITLE) != n: raise SystemExit(f'開到的不是隊伍 {n}：沒有動任何東西')

def set_team(want, number, save, own, ex=()):
    s = stage_page(device.shot())
    if not s: raise SystemExit('請從關卡頁開始（看得到隊伍旁的「編輯」）')
    if s['number'] != number: raise SystemExit(f"畫面上是隊伍 {s['number']}，不是 {number}：沒有動任何東西")
    hold, missing = vacancies([t[0] if t[1] > 0.5 else [] for t in s['cards']], [w[0] for w in want]); print('現在：' + '、'.join(map(say, s['cards'])))
    open_editor(number)
    for k, (ids, at) in enumerate(want):  # a chosen copy that is not the one in the team
        if at and k not in missing and not seek(ids, at, [])[3]: hold[hold.index(k)] = None; missing.append(k)
    for k in missing:
        ids, at = want[k]; im, page, place, dark = seek(ids, at, sorted({p for i in ids for p in own.get(i, [])})); to = hold.index(None)
        if dark: raise SystemExit(f'「{name(min(ids, key=int))}」已經在隊伍裡，沒有另一張')
        x, y, p, q = GRID; src = round(x + (place - 1) % 5 * p + q / 2), round(y + (place - 1) // 5 * p + q / 2)
        for _ in range(2):
            device.drag(*src, *slot(to)); time.sleep(0.8); im = still()
            if used(im)[place - 1]: break
        else: raise SystemExit(f'拖不進第 {to + 1} 格（COST 不夠？）；還沒存檔')
        hold[to] = k; print(f'{name(min(ids, key=int))}：第 {page} 頁第 {place} 格 → 第 {to + 1} 格')
    for a, b in moves(hold, range(5)):
        old = [art(im, i) for i in range(5)]; device.drag(*slot(a), *slot(b)); time.sleep(0.8); im = still(); exp = list(range(5)); exp.insert(b, exp.pop(a))
        if min(like(art(im, i), old[exp[i]]) for i in range(5)) < 0.6: raise SystemExit(f'第 {a + 1} 格拖到第 {b + 1} 格沒成功；還沒存檔')
        print(f'第 {a + 1} 格 → 第 {b + 1} 格')
    print('HP/攻擊：' + '　'.join(f'{i + 1} {t}' for i, t in enumerate(stats(im))))
    if not save: return print('還沒存檔：看過後按「決定」；不要就按「返回」→「否」')
    lit = lambda im: np.asarray(im.crop((DECIDE[0] - 120, DECIDE[1] - 25, DECIDE[0] - 60, DECIDE[1] + 25)).convert('RGB'))[..., 0].mean() > 160
    if lit(im): device.tap(*DECIDE); time.sleep(2); im = still()
    if lit(im) or not page_no(im): raise SystemExit('按了「決定」但沒有存好：請看畫面')
    device.tap(*BACK); time.sleep(3); return check(want, ex)

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8'); a = sys.argv[1:]; opt = lambda k: a[a.index(k) + 1] if k in a else None; ex = [int(v) for v in (opt('--ex') or '').split(',') if v]
    if a[:1] == ['page']: im = goto(int(a[1])) if len(a) > 1 else still(); print(page_no(im)); [print(k + 1, say(t), '（在隊伍裡）' if u else '') for k, (t, u) in enumerate(zip(tiles(im, GRID, 15), used(im)))]; sys.exit()
    if len(a) < 2 or a[0] not in ('check', 'find', 'set') or a[0] == 'set' and not opt('--team'): sys.exit(__doc__)
    own = owned(); want = team(a[1], own)
    if a[0] == 'check': sys.exit(not check(want, ex))
    if a[0] == 'set': sys.exit(set_team(want, int(opt('--team')), '--save' in a, own, ex) is False)
    for i, (ids, _) in enumerate(want): P = sorted({p for k in ids for p in own.get(k, [])}); print(i + 1, name(min(ids, key=int)), '、'.join(f'{(p - 1) // 15 + 1}-{(p - 1) % 15 + 1}' for p in P) if P else '有，位置沒記錄' if ids & set(own) else '名單裡沒有')
