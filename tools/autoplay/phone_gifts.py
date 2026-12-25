"""Read every spirit in the gift box of a real phone (hundreds of pages) from a screen video. Read-only: the only inputs are a swipe in the
text column and the ">" of the page bar, each one only while the live picture shows the undimmed gift screen; anything else stops the run.
Open 禮物盒 yourself, filter to 精靈 only, go to page FIRST and leave the list at its top. Phone with a 1440x3120 screen, on USB.
usage: python phone_gifts.py record FIRST LAST [--serial S]   2.5 s/page -> %TEMP%/wiz/g_NNN-NNN.h264, one file per 40 pages. Delete older ones first,
                                                             except to repeat a few pages "list" complained about: the newest recording of a row wins. The last page has no ">" and cannot be recorded
       python phone_gifts.py list --acct NAME                 videos -> box/NAME/gifts.tsv (needs icons.py's index)"""
import _winapi, collections, difflib, glob, msvcrt, os, pickle, re, subprocess, sys, threading, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from quiz import ADB, TMP, norm, ocr

# All coordinates are in the 1080x2340 video; the list window starts at y=684 and is 1080 high. A page holds 20 rows.
TOP, WIN, PITCH, CHUNK = 684, 1080, 238.5, 40
def buttons(f, k=1):
    """Window y of the centre of every fully visible 領取 button; f = the window, scaled down by k."""
    c = f[:, 1000 // k:1016 // k].astype(int).mean(1); on = (c[:, 0] > 185) & (c[:, 1] < 145) & (c[:, 2] < 140); ys = []; y = 0
    while y < len(on):
        a = y
        while y < len(on) and on[y]: y += 1
        if 48 <= (y - a) * k <= 72: ys.append((a + y) / 2 * k)
        y += 1
    return ys
def near(t, want): return len(t) >= len(want) and all(abs(a - b) <= 8 for a, b in zip(t, want))
FIRST_ROWS, LAST_ROWS = [159, 397, 636, 874], [194, 433, 672]

# ---------- record ----------
class Stop(SystemExit): pass
class Live:
    """screenrecord over USB: saved as it is, and decoded small (270x585) for the checks. Nothing is written on the phone."""
    def __init__(s, serial, path):
        s.f = None; s.n = 0
        s.a = subprocess.Popen([ADB, *serial, 'exec-out', 'screenrecord --output-format=h264 --size 1080x2340 --bit-rate 14000000 --time-limit 0 -'], stdout=subprocess.PIPE, bufsize=0)
        s.d = subprocess.Popen('ffmpeg -v quiet -flags low_delay -threads 1 -probesize 32 -analyzeduration 0 -f h264 -i - -fps_mode passthrough -vf scale=270:585:flags=area -pix_fmt rgb24 -f rawvideo -'.split(), stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        s.o = open(path, 'wb')
        for fn in (s.pump, s.read): threading.Thread(target=fn, daemon=True).start()
    def pump(s):
        try:
            while b := s.a.stdout.read(65536): s.o.write(b); s.d.stdin.write(b); s.d.stdin.flush()
        except (OSError, ValueError): pass  # closed
    def read(s):
        n = 270 * 585 * 3
        while len(b := s.d.stdout.read(n)) == n: s.f = np.frombuffer(b, np.uint8).reshape(585, 270, 3).astype(int); s.n += 1
    def close(s): time.sleep(.3); s.a.kill(); s.a.wait(); time.sleep(.3); s.o.close(); s.d.kill()
    def until(s, cond, secs):
        t = time.time(); n = s.n
        while time.time() - t < secs:
            if s.a.poll() is not None: raise Stop('video stream ended')
            if s.f is not None and s.n != n and cond(s.f): return True
            n = s.n; time.sleep(.01)
        return False

def live_rows(f): return buttons(f[TOP // 4:(TOP + WIN) // 4], 4)
def gift_screen(f):
    """Green filter button, red 全部領取 and the ">" arrow, all undimmed: a dialog, another app or the last page fails this."""
    g, r, a = f[153, 160:166].mean(0), f[153, 52:58].mean(0), f[455:460, 190:196].reshape(-1, 3).mean(0)
    return g[1] > g[0] + 30 and g[1] > g[2] + 40 and r[0] > r[1] + 80 and a[0] > a[2] + 60
def at_top(f): return gift_screen(f) and near(live_rows(f), FIRST_ROWS)
def at_end(f): t = live_rows(f); return len(t) == 3 and near(t, LAST_ROWS)

def record(first, last, serial):
    sh = subprocess.Popen([ADB, *serial, 'shell'], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL); v = None; t0 = time.time()
    def need(ok, why):
        if not ok: raise Stop(f'page {p}: {why} - stopped, nothing else tapped')
    def send(c): need(gift_screen(v.f), 'not the gift screen'); sh.stdin.write((c + '\n').encode()); sh.stdin.flush()
    def scroll():
        for _ in range(6):
            send('input swipe 700 2250 700 950 250'); time.sleep(.45); seen = [None, 0]
            def calm(f):
                t = live_rows(f); same = seen[0] is not None and len(t) == len(seen[0]) and all(abs(a - b) <= 32 for a, b in zip(t, seen[0]))
                seen[:] = [t, seen[1] + 1 if same else 0]; return at_end(f) or seen[1] >= 6
            need(v.until(calm, 4), 'the list keeps moving')
            if v.until(at_end, .25): return
        need(False, 'the end of the page was not reached')
    def number(): return v.f[450:464, 95:175].mean(2)
    p = first
    try:
        while p <= last:
            start = p; v = Live(serial, os.path.join(TMP, f'g_{p:03}-{min(last, p + CHUNK - 1):03}.h264')); need(v.until(at_top, 8), 'not at the top of the gift list')
            while True:
                time.sleep(.12); scroll(); new = p == last or p - start + 1 >= CHUNK
                if new: v.close(); v = Live(serial, os.path.join(TMP, 'tmp.h264')); need(v.until(at_end, 8), 'lost the end of the page')
                if p < last:
                    old = number(); send('input tap 1036 2440'); need(v.until(lambda f: np.abs(number() - old).mean() > 1.5 and at_top(f), 15), 'the page did not turn')
                p += 1
                if new: break
            v.close(); v = None; print(f'pages {start}-{p - 1} recorded, {time.time() - t0:.0f}s', flush=True)
    finally:
        if v: v.close()

# ---------- list ----------
def frames(path):
    r, w = _winapi.CreatePipe(None, 1 << 25); w = msvcrt.open_osfhandle(w, 0)  # subprocess.PIPE has a tiny buffer: 16 times slower
    d = subprocess.Popen(['ffmpeg', '-v', 'quiet', '-i', path, '-fps_mode', 'passthrough', '-vf', f'crop=1080:1220:0:{TOP - 44}', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], stdout=w); os.close(w)
    n = 1080 * 1220 * 3
    with os.fdopen(msvcrt.open_osfhandle(r, os.O_RDONLY | os.O_BINARY), 'rb', buffering=n) as f:
        while len(b := f.read(n)) == n: yield np.frombuffer(b, np.uint8).reshape(1220, 1080, 3)
    if d.wait() or b: raise RuntimeError(f'{path}: decoding broke off')

def error(a, b, d):
    """Mismatch when the content moved up by d lines from a to b."""
    h = len(a); return np.abs((a[d:] if d >= 0 else a[:d]) - (b[:h - d] if d >= 0 else b[-d:])).mean() if abs(d) < h else 1e9

def shift(a, b):
    """How far the content moved up between two frames (px; negative = down). a, b = every 2nd line of the window."""
    rough = sorted(range(-30, 165), key=lambda d: error(a[::2, ::3], b[::2, ::3], d))[:5]  # every 4 px first, then exact around the best five
    return 2 * min({d for r in rough for d in range(2 * r - 2, 2 * r + 3)}, key=lambda d: error(a, b, d))

def rows_of(seen, moves):
    """seen = [(row, step, quality, icon, name)], moves = [(d, before, after)] -> {row: best}. A page has 20 rows, but equal cards in a row can make
    steps look too long or short: the steps that fit another length (nearly) as well are corrected until the last row is number 20."""
    fix = [0] * len(moves); lost = [i for i, (d, a, b) in enumerate(moves) if error(a, b, d // 2) > 15]  # right steps measure 1-13; more = the pictures do not overlap
    if len(lost) == 1: fix[lost[0]] = 19 - max(s[0] for s in seen)  # a row skipped there stays missing and gets reported
    while over := max(r + sum(fix[:step]) for r, step, *_ in seen) - 19:
        sign = 1 if over > 0 else -1; options = []
        for i, (d, a, b) in enumerate(moves):
            now = error(a, b, round(d + fix[i] * PITCH) // 2)
            options += [(min(error(a, b, round(d + (fix[i] - sign * k) * PITCH) // 2 + e) for e in (-1, 0, 1)) - now, i, k) for k in range(1, abs(over) + 1)]
        cost, i, k = min(options, default=(99, 0, 0))
        if cost > 6: break
        fix[i] -= sign * k
    best = {}
    for r, step, q, icon, name in seen:
        r += sum(fix[:step])
        if r not in best or q <= best[r][0]: best[r] = (q, icon, name)
    return best

def extract(path):
    """One video; the result is kept next to it, so a second run is quick."""
    keep = path[:-5] + '.pkl'
    if not (os.path.exists(keep) and os.path.getmtime(keep) > os.path.getmtime(path)):
        got = read_video(path)
        with open(keep, 'wb') as f: pickle.dump(got, f)
    with open(keep, 'rb') as f: return pickle.load(f)

def read_video(path):
    """-> [(page, row, icon, name strip)], [pages that do not show exactly 20 rows]"""
    page = int(re.search(r'g_(\d+)', path)[1]); out = []; bad = []; prev = None; pos = 0; first = None; seen = []; moves = []
    def flush():
        nonlocal page
        if len({s[0] for s in seen}) < 6: return  # the video is still settling at the start of a file
        best = rows_of(seen, moves)
        if sorted(best) != list(range(20)): bad.append(page)
        out.extend((page, r, *best[r][1:]) for r in sorted(best)); page += 1
    for f in frames(path):
        w = f[44:44 + WIN]; t = buttons(w); num = f[1158:1215, 380:700].astype(int).mean(2); s = w[::2, 52:720:6].astype(np.int16).mean(2); d = 0
        if prev:
            if np.abs(num - prev[1]).mean() > 2 and near(t[:1], FIRST_ROWS[:1]): flush(); pos = 0; seen = []; moves = []; first = None  # a decode glitch can also change the number
            elif np.abs(s - prev[0]).mean() >= 2.5:
                d = shift(prev[0], s); pos += d
                if d: moves.append((d, prev[0], s))
        prev = (s, num)
        if first is None and t: first = t[0]
        for y in t:
            r = (y + pos - first) / PITCH; k = round(r); c = round(y) + 44
            if abs(r - k) > .12 or k < 0 or c < 166 or c > 1065: continue  # icon cut by the header or the page bar
            nm = f[c - 101:c - 50, 250:1034]; q = bool(d) + 50 * ((nm[:, :, 0].astype(int) - nm[:, :, 2]) > 70).mean()  # gold sparks of the finger
            seen.append((k, len(moves), q, np.asarray(Image.fromarray(f[c - 120:c + 59, 52:231]).resize((90, 90), Image.LANCZOS)), nm.max(2)))
    flush(); return out, bad

def unit(v): v = np.asarray(v, np.float32); v = v.reshape(len(v), -1); v = v - v.mean(1, keepdims=True); return v / (np.linalg.norm(v, axis=1, keepdims=True) + 1e-6)
def strip(a, i):
    """Windows OCR misses short text in a wide empty strip: crop to the text, black on white, wide margin."""
    x = np.where((a > 150).any(0))[0]; a = a[:, :x[-1] + 8] if len(x) else a; w, h = a.shape[1] * 2, a.shape[0] * 2
    o = Image.new('L', (w + 120, 220), 255); o.paste(Image.fromarray(255 - a).resize((w, h), Image.LANCZOS), (60, 59)); p = os.path.join(TMP, f'gift_{i}.png'); o.save(p); return p

def accept(name_like, pic, lead):
    """The on-screen name decides; without a readable name the picture must be clear and well ahead of any other card."""
    return name_like >= .97 or (name_like >= .9 and pic >= .6) or (name_like >= .7 and pic >= .75) or (name_like >= .4 and pic >= .8 and lead >= .08) or (pic >= .82 and lead >= .1)

def make_list(out):
    import box; from icons import INDEX, N, Matcher, feat
    files = sorted(glob.glob(os.path.join(TMP, 'g_[0-9]*.h264')), key=os.path.getmtime)
    if not files: raise Stop('no recordings: run "record" first')
    with ProcessPoolExecutor(6) as ex: rows = {r[:2]: r for got, _ in ex.map(extract, files) for r in got}
    rows = [rows[k] for k in sorted(rows)]; n = collections.Counter(r[0] for r in rows)
    print(f'{len(rows)} spirits on pages {min(n)}-{max(n)}', *(f'!! page {p}: {n[p]} rows' for p in range(1, max(n) + 1) if n[p] != 20))
    m = Matcher(); K = np.ones((N, N), bool); K[:9, 16:] = False  # the +10 mark
    icon = unit(np.array([feat(Image.fromarray(r[2])) for r in rows])[:, K]); text = unit([np.asarray(Image.fromarray(r[3]).resize((196, 13), Image.BOX)) for r in rows])
    left = np.ones(len(rows), bool); groups = []
    while left.any(): i = int(np.argmax(left)); s = left & (icon @ icon[i] > .96) & (text @ text[i] > .8); s[i] = True; left &= ~s; groups.append(np.where(s)[0])
    names = []; paths = [strip(rows[g[0]][3], i) for i, g in enumerate(groups)]
    for i in range(0, len(paths), 60): names += [''.join(l['text'] for l in sorted(r, key=lambda l: l['x'])) for r in ocr(paths[i:i + 60])]
    pic = icon[[g[0] for g in groups]] @ unit(np.load(INDEX)['feats'][:, K]).T
    by = collections.defaultdict(list); at = {q: j for j, ids in enumerate(m.ids) for q in ids}
    for q, c in m.cards.items(): by[norm(c['name'])].append(q)
    letters = {k: collections.Counter(k) for k in by}; res = collections.OrderedDict()
    for g, t, pc in zip(groups, names, pic):
        n = norm(t); cn = collections.Counter(n); like = sorted(by, key=lambda k: -(cn & letters[k]).total() / (len(n) + len(k) + 1))[:40] if n else []
        c = [(difflib.SequenceMatcher(None, n, norm(m.cards[q]['name'])).ratio(), float(pc[at[q]]) if q in at else 0, q) for q in {q for k in like for q in by[k]} | {q for j in np.argsort(-pc)[:25] for q in m.ids[j]}]
        c.sort(key=lambda x: (-x[0] - x[1], int(x[2]))); r, p, q = c[0]; nm = m.cards[q]['name']; lead = r + p - next((x[0] + x[1] for x in c if m.cards[x[2]]['name'] != nm), 0)
        ids = tuple(x[2] for x in c if m.cards[x[2]]['name'] == nm and x[1] >= p - .012) if accept(r, p, lead) else ('?' + (t or f'(名稱讀不到 {len(res) + 1})'),)
        res.setdefault(ids, []).append((g, r, p, t))
    os.makedirs(out, exist_ok=True); un = 0
    for f in glob.glob(os.path.join(glob.escape(out), 'unknown_gifts_*.png')): os.remove(f)
    with open(os.path.join(out, 'gifts.tsv'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('\t'.join('id count name attr race rank cost hp atk pages AS AS2 SS SS2 same_icon'.split()) + '\n')
        for ids, gs in res.items():
            c = m.cards.get(ids[0], {}); L = str(c.get('rank', '')).startswith('L'); ps = sorted({rows[i][0] for g in gs for i in g[0]}); qid = ids[0]
            if not c: un += 1; qid = f'?{un}'; Image.fromarray(rows[gs[0][0][0]][2]).save(os.path.join(out, f'unknown_gifts_{un}.png'))
            f.write('\t'.join(str(x) for x in [qid, sum(len(g[0]) for g in gs), c.get('name') or ids[0][1:], '/'.join(filter(None, [c.get('attr'), c.get('attr2')])), c.get('race', ''), c.get('rank', ''), c.get('cost', ''), c.get('hp', ''), c.get('atk', ''),
                ' '.join(map(str, ps[:10])) + (' …' if len(ps) > 10 else ''), box.skill('as', c.get('as')), box.skill('as2', c.get('as2')) if L else '', box.skill('ss', c.get('ss')), box.skill('ss2', c.get('ss2')) if L else '', ' '.join(ids[1:])]) + '\n')
    weak = [(t, m.cards[ids[0]]['name'], round(r, 2), round(p, 2)) for ids, gs in res.items() if ids[0][0] != '?' for g, r, p, t in gs if r < .75]
    print(f'{len(res)} different, {un} not in the wiki index -> {os.path.join(out, "gifts.tsv")}\naccepted mostly by picture (screen text, card, name, picture):', *weak, sep='\n  ')

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8'); a = sys.argv[1:]
    opt = lambda k: a[a.index(k) + 1] if k in a else None
    if a[:1] == ['record'] and len(a) >= 3: record(int(a[1]), int(a[2]), ['-s', opt('--serial')] if opt('--serial') else [])
    elif a[:1] == ['list'] and opt('--acct'): make_list(os.path.join(HERE, '..', '..', 'box', opt('--acct')))
    else: sys.exit(__doc__)
