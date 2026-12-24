"""Read which cards the account has. Read-only: never taps a card or a 領取 button, and stops when a screen is not the expected one.
usage: python box.py cards [--acct NAME]    every owned card (持有卡片 + 保管庫N)   -> box/NAME/cards.tsv
       python box.py gifts [--acct NAME]    spirits still in the gift box          -> box/NAME/gifts.tsv
Start from any normal menu screen (bottom nav visible). First time: node sim/tools/wiki-cards.js ; python icons.py
Leaves the in-game display filter on "show all" (cards) / "精靈 only" (gifts); a card the index can't name is marked ? and its picture saved next to the list."""
import difflib, json, os, re, subprocess, sys, time
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from quiz import ADB, TMP, norm, ocr
from icons import Matcher, feat

ROOT = os.path.join(HERE, '..', '..'); WIKI = os.path.join(ROOT, 'sim', 'data', 'wiki')
def sure(score, lead, fav):
    """Measured on 189 real tiles: right ones score .87+ (favourites .59+), cards the wiki lacks .71-.79 with no lead over other icons."""
    return score >= .84 or (score >= .7 and lead >= .06) or (score >= .6 and lead >= .15) or (fav and score >= .56 and lead >= .03)
class Stop(SystemExit): pass

# ---------- screen: everything below works in 900x1600 coordinates ----------
_fit = None
def grab():
    global _fit
    raw = subprocess.run([ADB, 'exec-out', 'screencap'], capture_output=True).stdout
    if len(raw) < 16: raise Stop('no picture from adb (device connected?)')
    w, h = np.frombuffer(raw[:8], '<u4').tolist(); head = len(raw) - w * h * 4
    im = Image.fromarray(np.frombuffer(raw, np.uint8, offset=head).reshape(h, w, 4)[:, :, :3])
    k = min(w / 900, h / 1600); _fit = (k, (w - 900 * k) / 2, (h - 1600 * k) / 2)  # taller phones centre the 9:16 game area
    if (w, h) != (900, 1600): im = im.crop((round(_fit[1]), round(_fit[2]), round(_fit[1] + 900 * k), round(_fit[2] + 1600 * k))).resize((900, 1600), Image.LANCZOS)
    return im

def px(x, y): return str(round(x * _fit[0] + _fit[1])), str(round(y * _fit[0] + _fit[2]))
def tap(x, y): subprocess.run([ADB, 'shell', 'input', 'tap', *px(x, y)])
def swipe(x, y0, y1, ms): subprocess.run([ADB, 'shell', 'input', 'swipe', *px(x, y0), *px(x, y1), str(ms)])

def read(im, *boxes, scale=2):
    ps = []
    for i, b in enumerate(boxes):
        p = os.path.join(TMP, f'box_{i}.png'); c = im.crop(b); c.resize((c.width * scale, c.height * scale), Image.LANCZOS).save(p); ps.append(p)
    return [''.join(l['text'] for l in sorted(r, key=lambda l: (l['y'] // 20, l['x']))) for r in ocr(ps)]

def wait(what, box, pat, secs=15):
    """Poll until the text in box matches; the only way this tool moves on after a tap."""
    t = time.time(); s = ''
    while time.time() - t < secs:
        im = grab(); s = read(im, box)[0]
        if re.search(pat, s): return im
    raise Stop(f'expected {what}, screen says "{s}" - stopped without tapping anything else')

NAV = (0, 1540, 900, 1600); HEAD = (290, 95, 830, 145); FAV = r'最愛'
def nav(x, *expect):
    if not re.search('主頁|活動|卡片', read(grab(), NAV)[0]): raise Stop('no bottom menu here (battle or dialog open?) - go to the home screen first')
    tap(x, 1523); return wait(*expect)

def red(im, x, y):
    r, g, b = np.asarray(im.crop((x - 60, y + 14, x + 60, y + 20))).reshape(-1, 3).mean(0); return r > g

# ---------- owned cards ----------
X0, Y0, PITCH, SIZE = 71, 193, 155.7, 136
def tiles(im): return [im.crop((round(X0 + c * PITCH), round(Y0 + r * PITCH), round(X0 + c * PITCH) + SIZE, round(Y0 + r * PITCH) + SIZE)) for r in range(6) for c in range(5)]
def filled(t): return (np.asarray(t)[112:134, 3:36].min(2) > 225).mean() > .04  # white cost digits
PAGE = (365, 1150, 535, 1195)
def _pat(im): a = np.asarray(im.convert('L')).astype(float); return (a - a.mean()) / (a.std() + 1)
LOADING = _pat(Image.open(os.path.join(HERE, 'loading.png')))  # the magic-circle shown while the game still downloads a card picture
def loading(t): return (_pat(t.crop((34, 35, 84, 85))) * LOADING).mean() > .6
def frame(t): return np.asarray(t)[20:110, :4].max(2).mean()  # brightness of the attribute-coloured frame: 189+ normally, 85-160 on a darkened favourite (its star blinks, so it is no use)
DIGITS = (np.asarray(Image.open(os.path.join(HERE, 'digits.png'))) > 128).reshape(20, 10, 18).transpose(1, 0, 2)
def cost_of(im, n):
    """Cost printed on tile n: the biggest glyph whose strokes are all there (an 8 contains a 3; the art only adds white, never removes it)."""
    x, y = round(X0 + n % 5 * PITCH) - 3, round(Y0 + n // 5 * PITCH) + 122; a = np.asarray(im.crop((x, y, x + 44, y + 20))).min(2) > 200; v = ''
    for x in (4, 21):
        r = [max(a[:, x + d:x + d + 18][g].mean() for d in (-1, 0, 1)) for g in DIGITS]; ok = [d for d in range(10) if r[d] >= .92]
        if ok or max(r) > .6: v += str(max(ok, key=lambda d: DIGITS[d].sum()) if ok else int(np.argmax(r)))
    return int(v or 0)

def loaded_page():
    """-> [(tile, cost now, favourite?)]"""
    for _ in range(40):
        im = grab(); at = tiles(im); on = [n for n, t in enumerate(at) if filled(t)]
        if any(loading(at[n]) for n in on): time.sleep(.5); continue
        dark = [n for n in on if frame(at[n]) < 215 or np.asarray(at[n])[30:80, 30:80].max(2).mean() < 130]
        if dark:  # glitter sweeps over the cards and only adds light: the darkest of several frames is the real picture
            more = [tiles(grab()) for _ in range(6)]
            for n in dark: at[n] = Image.fromarray(np.min([np.asarray(at[n]), *(np.asarray(m[n]) for m in more)], 0))
        return [(at[n], cost_of(im, n), frame(at[n]) < 172) for n in on]
    print('!! some card pictures did not load; they will be listed as ?'); return [(at[n], cost_of(im, n), False) for n in on]

def settle(old=None, secs=6):
    """Wait until the page number differs from old and the grid stopped sliding (median: L cards glitter and the backdrop moves)."""
    t = time.time(); prev = None
    while time.time() - t < secs:
        im = grab(); page = np.asarray(im.crop(PAGE).convert('L')).astype(int); grid = np.asarray(im.crop((60, 240, 840, 1100)).convert('L').resize((78, 86))).astype(int)
        if prev is not None and np.median(np.abs(grid - prev)) < 4 and (old is None or np.abs(page - old).mean() > 2): return im, page
        prev = grid
    return None, None  # did not turn: last page

def owned():
    """'所有數 189/900' (blinks with '有沒顯示的精靈' when the filter hides something)"""
    t = time.time()
    while time.time() - t < 15:
        a = re.sub('[Oo]', '0', read(grab(), (60, 1130, 290, 1165), scale=3)[0])
        if m := re.search(r'數\D*(\d+)\s*[/／]', a): return int(m[1])
    raise Stop('cannot read the owned count (所有數)')

def show_all():
    """Every filter button red = shown; green = (partly) hidden."""
    tap(740, 1172); im = wait('the filter dialog', (60, 70, 840, 130), '顯示方式')
    for x, y in [(x, y) for y in (190, 302, 413, 525) for x in (190, 450, 710)]:
        if red(im, x, y): continue
        tap(x, y); time.sleep(1); im = grab()
        rows = {}
        for l in find(im, '全部ON|全部0N'): rows['on'] = l
        if rows:
            tap(*rows['on']); time.sleep(.6); ok = [p for p in find(grab(), r'^[O0]K') ]
            if not ok: raise Stop('filter sub-dialog without OK')
            tap(*min(ok, key=lambda p: p[1])); im = wait('the filter dialog', (60, 70, 840, 130), '顯示方式'); time.sleep(.5); im = grab()
        if not red(im, x, y): raise Stop(f'filter button at {x},{y} stays off')
    tap(450, 1438); return wait('the card list', HEAD, FAV)

def find(im, pat):
    p = os.path.join(TMP, 'box_f.png'); im.save(p)
    return [(l['x'] + l['w'] // 2, l['y'] + l['h'] // 2) for l in ocr([p])[0] if re.search(pat, l['text'])]

def pages_of(n):
    tap(312, 1173); time.sleep(.8)  # <<: first page
    im, page = settle(); got = []
    while im and len(got) < n:
        if not filled(tiles(im)[-1]): time.sleep(1)  # a mostly empty page looks still while it slides in
        got += loaded_page()
        if len(got) >= n: break
        tap(860, 650); im, page = settle(page)
    return got

def read_tab(tab):
    n = owned(); got = pages_of(n) if n else []
    if len(got) < n: print(f'{tab}: filter hides some cards, turning everything on'); show_all(); time.sleep(1); got = pages_of(n)
    print(f'{tab}: {len(got)}/{n} cards' + ('' if len(got) == n else '  !! count does not match, do not trust this list'))
    return got

def cards_cmd(out):
    m = Matcher(); im = grab()
    if not re.search(FAV, read(im, HEAD)[0]):
        nav(373, 'the 卡片 menu', (560, 1160, 840, 1290), '最愛|加入'); tap(708, 1208); wait('統一加入我的最愛', HEAD, FAV)
    got = []; tabs = [('持有卡片', 170), ('保管庫1', 451)]
    for tab, x in tabs: tap(x, 1270); time.sleep(1); got += [(tab, t) for t in read_tab(tab)]
    if m2 := re.search(r'保管庫[2-9２]', read(grab(), (30, 1240, 870, 1300))[0]): print('!! more vault tabs than this tool reads:', m2[0])
    save(m, out, 'cards.tsv', [t for _, (t, *_) in got], [{'where': w, 'cost_now': c, 'fav': '★' if f else ''} for w, (_, c, f) in got])

# ---------- gift box ----------
TOP, BOTTOM, ROW = 432, 1262, 195
def rows_of(im):
    """y of the top of every fully visible gift icon (found by its red 領取 button)."""
    a = np.asarray(im.crop((625, TOP, 690, BOTTOM))).astype(int); on = ((a[:, :, 0] > 150) & (a[:, :, 1] < 110)).mean(1) > .5
    ys = []; y = 0
    while y < len(on):
        if on[y]:
            y0 = y
            while y < len(on) and on[y]: y += 1
            mid = TOP + (y0 + y) // 2
            if y - y0 >= 38 and mid + GY >= TOP and mid + GY + GS <= BOTTOM: ys.append(mid)
        y += 1
    return ys

def gifts_cmd(out):
    m = Matcher(); title = (300, 225, 600, 275)
    nav(78, 'the home screen', (760, 855, 870, 895), '禮物|物盒'); tap(813, 828); wait('禮物一覽', title, '禮物')  # re-entering resets the scroll position
    tap(636, 372); im = wait('the gift filter', (200, 255, 700, 300), '顯示內容')
    for x, y in [(x, y) for y in (497, 627, 757, 887) for x in (190, 450, 710)][:11]:  # only 精靈 on
        if red(im, x, y) != ((x, y) == (710, 757)): tap(x, y); time.sleep(.4)
    tap(320, 1146); wait('the gift list', title, '禮物')
    im = still(); page = read(im, (320, 1290, 580, 1345), scale=3)[0].replace('O', '0')
    if re.search(r'[/／]\s*([2-9]|1\d)', page): print(f'!! gift box has several pages ({page}); only this one is read')
    top0 = 0; ys = rows_of(im); got = [(y, im) for y in ys]; last = ys[-1] if ys else 0  # keyed by position in the whole list
    while ys:
        swipe(330, 1100, 840, 1200); new = still(); ny = rows_of(new)
        dy = shift(im, new)
        if dy == 0: break
        top0 += dy
        for y in ny:
            if y + top0 <= last + ROW / 2: continue  # seen on the previous screen
            if abs(y + top0 - last - ROW) > 25: raise Stop('skipped a row in the gift list')
            got.append((y, new)); last = y + top0
        im, ys = new, ny
    names = []
    for i in range(0, len(got), 40): names += read_many([g.crop((210, y - 88, 860, y - 40)) for y, g in got[i:i + 40]], [g.crop((210, y - 40, 600, y + 5)) for y, g in got[i:i + 40]])
    print(f'gift box: {len(got)} spirits')
    save(m, out, 'gifts.tsv', [icon_at(g, y) for y, g in got], [{'from': b} for _, b in names], [a for a, _ in names])

def still():
    prev = None
    for _ in range(25):
        im = grab(); a = np.asarray(im.crop((40, TOP, 860, BOTTOM)).convert('L').resize((82, 83))).astype(int)
        if prev is not None and np.abs(a - prev).mean() < .8: return im
        prev = a
    raise Stop('gift list keeps moving')

def shift(a, b):
    """How far the list scrolled: the offset under which icons + text overlap best. A drag moves it 300-600px (fling), always less than the overlap needs."""
    A, B = (np.asarray(i.crop((48, TOP, 600, BOTTOM)).convert('L')).astype(int) for i in (a, b)); H = len(A)
    if np.abs(A - B).mean() < 2: return 0  # bottom reached
    s, d = min((np.abs(A[d:] - B[:H - d]).mean(), d) for d in range(1, H - 160))
    if s > 20: raise Stop('lost my place in the gift list')
    return d

def icon_at(im, y): return im.crop((GX, y + GY, GX + GS, y + GY + GS))
GX, GY, GS = 48, -105, 148

def read_many(*cols):
    ps = []
    for i, c in enumerate([c for col in cols for c in col]): p = os.path.join(TMP, f'box_m{i}.png'); c.resize((c.width * 3, c.height * 3), Image.LANCZOS).save(p); ps.append(p)
    t = [''.join(l['text'] for l in r) for r in ocr(ps)]; n = len(cols[0]); return list(zip(t[:n], t[n:]))

# ---------- output ----------
def skill(tab, name, cache={}):
    if tab not in cache: cache[tab] = json.load(open(os.path.join(WIKI, tab + '.json'), encoding='utf-8'))
    d = cache[tab].get(name) or {}
    return re.sub(r'<[^>]+>|\s+', ' ', f"[{d.get('type', '')}]{d.get('info', '')}" + (f"（答對{d['turn']}題）" if d.get('turn') else '')).strip() if d else ''

def save(m, out, fname, icons, extra, shown=None):
    os.makedirs(out, exist_ok=True); groups = {}; bad = 0
    for f in os.listdir(out):  # pictures from the previous run
        if f.startswith(f'unknown_{fname[:-4]}_'): os.remove(os.path.join(out, f))
    for i, ((ids, score, lead), e) in enumerate(zip(m.match([feat(t) for t in icons]) if icons else [], extra)):
        if not ids or not sure(score, lead, e.get('fav')): bad += 1; p = os.path.normpath(os.path.join(out, f'unknown_{fname[:-4]}_{i + 1}.png')); icons[i].save(p); print(f'? #{i + 1} (best guess {m.cards[ids[0]]['name'] if ids else '-'}, {score:.2f}) {p}'); ids = ['?' + str(i + 1)]
        now = e.get('cost_now')  # versions that share one icon: the exact cost first, then those a cost-down potential could explain
        if now: ids = sorted(ids, key=lambda k: (m.cards.get(k, {}).get('cost') != now, m.cards.get(k, {}).get('cost', 0) < now))
        name = m.cards.get(ids[0], {}).get('name', '')
        if shown and shown[i] and name and difflib.SequenceMatcher(None, norm(shown[i]), norm(name)).ratio() < .5: print(f'!! #{i + 1}: icon says {name}, the screen text reads "{shown[i]}" - check by eye')
        groups.setdefault((tuple(ids), *e.values()), []).append(score)
    cols = ['id', 'count', 'name', 'attr', 'race', 'rank', 'cost', 'hp', 'atk', *(extra[0] if extra else {}), 'AS', 'AS2', 'SS', 'SS2', 'same_icon']
    path = os.path.join(out, fname)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\t'.join(cols) + '\n')
        for (ids, *ev), ds in groups.items():
            c = m.cards.get(ids[0], {}); L = str(c.get('rank', '')).startswith('L')
            f.write('\t'.join(str(x) for x in [ids[0], len(ds), c.get('name', '?'), '/'.join(filter(None, [c.get('attr'), c.get('attr2')])), c.get('race', ''), c.get('rank', ''), c.get('cost', ''), c.get('hp', ''), c.get('atk', ''), *ev,
                skill('as', c.get('as')), skill('as2', c.get('as2')) if L else '', skill('ss', c.get('ss')), skill('ss2', c.get('ss2')) if L else '', ' '.join(ids[1:])]) + '\n')
    print(f'{len(icons)} cards, {len(groups)} different, {bad} not recognised -> {os.path.normpath(path)}')

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    a = sys.argv[1:]; acct = a[a.index('--acct') + 1] if '--acct' in a else 'test'
    cmd = {'cards': cards_cmd, 'gifts': gifts_cmd}.get(a[0] if a else '')
    if not cmd: sys.exit(__doc__)
    t = time.time(); cmd(os.path.join(ROOT, 'box', acct)); print(f'{time.time() - t:.0f}s')
