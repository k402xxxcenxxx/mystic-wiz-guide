"""Answer the on-screen 4-choice quiz: screenshot -> OCR -> wiki bank lookup -> tap.
usage: python quiz.py [--tap] [--log FILE]   (prints question, options, chosen)
       python quiz.py --battle --go GX GY [--rec PREFIX [SECS]]   (tap genre at full-res GX,GY, then answer as soon as the question is readable)"""
import json, os, re, subprocess, sys, time, unicodedata, difflib, collections
HERE = os.path.dirname(os.path.abspath(__file__))
ADB = os.path.expandvars(r'%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe')
TMP = os.path.join(os.environ['TEMP'], 'wiz'); os.makedirs(TMP, exist_ok=True)
Q_BOX = (30, 600, 870, 890); OPT_Y = [1017, 1148, 1279, 1409]
if '--battle' in sys.argv:  # in-battle layout (question panel sits lower)
    Q_BOX = (20, 670, 880, 895); OPT_Y = [1033, 1163, 1292, 1422]

def norm(s):
    s = unicodedata.normalize('NFKC', s)
    return re.sub(r'[\s\W_]+', '', s).lower()

_bank = None
def bank():
    global _bank
    if _bank: return _bank
    rows = json.load(open(os.path.join(HERE, 'data', 'quiz-四選一.json'), encoding='utf-8'))
    items = []; idx = collections.defaultdict(list)
    for r in rows:
        if len(r) < 4: continue
        q = norm(r[2]); items.append((q, r[3], r[1]))
        for i in range(len(q) - 1): idx[q[i:i + 2]].append(len(items) - 1)
    _bank = (items, idx); return _bank

def lookup(q):
    items, idx = bank(); qn = norm(q)
    cnt = collections.Counter()
    for i in range(len(qn) - 1):
        post = set(idx.get(qn[i:i + 2], ()))
        for j in post: cnt[j] += 1.0 / (1 + len(post)) ** 0.5
    best = []
    for j, _ in cnt.most_common(60):
        best.append((difflib.SequenceMatcher(None, qn, items[j][0]).ratio(), j))
    best.sort(reverse=True)
    return [(s, items[j][1], items[j][0]) for s, j in best[:3]]

def note_miss(q, o):
    # questions the wiki bank lacks -> later contrib/ draft
    with open(os.path.join(HERE, 'data', 'misses.jsonl'), 'a', encoding='utf-8') as f:
        f.write(json.dumps(dict(q=q, opts=o, t=time.strftime('%F %T')), ensure_ascii=False) + '\n')

def shot(path):
    with open(path, 'wb') as f: subprocess.run([ADB, 'exec-out', 'screencap', '-p'], stdout=f)

def ocr(paths):
    r = subprocess.run(['powershell', '-NoProfile', '-File', os.path.join(HERE, 'ocr.ps1'), *paths], capture_output=True)
    return [x['lines'] or [] for x in json.loads(r.stdout.decode('utf-8-sig') or '[]')]

def text_rows(im):
    """Row bands of light text in the question panel. OCR mis-reads a multi-line block as vertical text, so each line is OCR'd alone."""
    import numpy as np
    a = np.asarray(im.convert('L'))[:, 40:-40] > 190
    on = a.sum(axis=1) >= 3; rows = []; y = 0; n = len(on)
    while y < n:
        if on[y]:
            y0 = y
            while y < n and (on[y] or (y + 1 < n and on[min(n - 1, y + 6)])): y += 1
            if y - y0 >= 18: rows.append((max(0, y0 - 6), min(n, y + 6)))
        y += 1
    return rows

def read_screen():
    from PIL import Image
    p = os.path.join(TMP, 'qs.png'); shot(p); im = Image.open(p)
    qbox = im.crop(Q_BOX); rows = text_rows(qbox.crop((0, 0, qbox.width, qbox.height - 45)))[:4]  # drop category/score strip
    paths = []
    for i, (a, b) in enumerate(rows):
        pth = os.path.join(TMP, f'ql{i}.png'); qbox.crop((0, a, qbox.width, b)).save(pth); paths.append(pth)
    for i, y in enumerate(OPT_Y):  # one crop per option: stacked short options are otherwise read as vertical text
        pth = os.path.join(TMP, f'qo{i}.png'); im.crop((100, y - 40, 850, y + 40)).save(pth); paths.append(pth)
    res = ocr(paths); nq = len(rows)
    question = ''.join(l['text'] for r in res[:nq] for l in r)
    opts = [''.join(l['text'] for l in r) for r in res[nq:]]
    miss = [i for i, o in enumerate(opts) if not o]
    if miss:  # short answers (2-3 chars) sometimes come back empty: retry those crops at 2x
        big = []
        for i in miss:
            c = Image.open(paths[nq + i]); pth = os.path.join(TMP, f'qo{i}x2.png'); c.resize((c.width * 2, c.height * 2)).save(pth); big.append(pth)
        for i, r in zip(miss, ocr(big)): opts[i] = ''.join(l['text'] for l in r)
    return question, opts

def choose(question, opts):
    hits = lookup(question)
    if not hits or hits[0][0] < 0.6: return None, hits
    nm = lambda s: norm(s) or re.sub(r'\s+', '', unicodedata.normalize('NFKC', s))  # symbol-only answers (○, ＋, ...) norm to ''
    ans = nm(hits[0][1])
    sc = [difflib.SequenceMatcher(None, ans, nm(o)).ratio() if o else 0 for o in opts]
    k = max(range(4), key=lambda i: sc[i])
    if sc[k] < 0.5 and [bool(o) for o in opts].count(False) == 1 and max(sc) < 0.3:
        k = [bool(o) for o in opts].index(False); sc[k] = 1  # answer not among the 3 options OCR could read -> the unreadable one
    return (k if sc[k] >= 0.5 else None), hits

if __name__ == '__main__' and not {'--n', '--auto', '--go'} & set(sys.argv):
    t0 = time.time(); q, o = read_screen(); k, hits = choose(q, o)
    if k is None and len(q) > 6: note_miss(q, o)
    print('Q:', q); print('O:', o); print('hit:', [(round(s, 2), a) for s, a, _ in hits]); print('pick:', None if k is None else k + 1, f'{time.time()-t0:.1f}s')
    if '--tap' in sys.argv and k is not None:
        subprocess.run([ADB, 'shell', 'input', 'tap', '450', str(OPT_Y[k])])

def score(im):
    # OCR can't read the lone digit; use the number box pixels (changes only when 答對數 goes up)
    return im.crop((770, 85, 830, 130)).convert('L').resize((12, 9)).tobytes()

def run(n, logf):
    """Answer n questions in a row; log JSONL. correct = on-screen 答對數 went up."""
    from PIL import Image
    prev = None; stats = collections.Counter()
    p0 = os.path.join(TMP, 'qb.png'); shot(p0); prev = score(Image.open(p0))
    for i in range(n):
        for _ in range(6):
            q, o = read_screen()
            if len(q) > 6 and all(o):
                q2, o2 = read_screen()
                if q2 == q and o2 == o: break
            time.sleep(1.0)
        else:
            print('no question on screen; stopping'); break
        t0 = time.time(); k, hits = choose(q, o)
        guess = k is None
        if guess: k = 0; note_miss(q, o)
        subprocess.run([ADB, 'shell', 'input', 'tap', '450', str(OPT_Y[k])])
        time.sleep(1.2)
        p = os.path.join(TMP, 'qa.png'); shot(p); sc = score(Image.open(p))
        correct = prev is not None and max(abs(a - b) for a, b in zip(sc, prev)) > 40
        prev = sc
        stats['n'] += 1; stats['hit'] += (not guess); stats['correct'] += correct
        rec = dict(q=q, opts=o, hit=[(round(s, 2), a) for s, a, _ in hits], pick=k + 1, guess=guess, correct=correct)
        open(logf, 'a', encoding='utf-8').write(json.dumps(rec, ensure_ascii=False) + '\n')
        print(i + 1, 'hit' if not guess else 'GUESS', 'OK' if correct else 'WRONG', q[:30], flush=True)
        time.sleep(2.5)
    print(dict(stats))

if __name__ == '__main__' and '--n' in sys.argv:
    run(int(sys.argv[sys.argv.index('--n') + 1]), os.path.join(TMP, 'quiz-log.jsonl'))

def battle_loop(n):
    """Rough in-battle driver: pick first genre, answer, dismiss popups. Logs hit/guess per question."""
    stats = collections.Counter(); logf = os.path.join(TMP, 'battle-quiz-log.jsonl')
    for i in range(n * 3):
        if stats['n'] >= n: break
        q, o = read_screen()
        if len(q) > 6 and all(o):
            k, hits = choose(q, o)
            for _ in range(3):  # garbled mid-animation read -> re-read before giving up
                if k is not None: break
                time.sleep(0.7); q, o = read_screen(); k, hits = choose(q, o)
            guess = k is None; k = 0 if guess else k
            if guess: note_miss(q, o)
            subprocess.run([ADB, 'shell', 'input', 'tap', '450', str(OPT_Y[k])])
            stats['n'] += 1; stats['hit'] += (not guess)
            open(logf, 'a', encoding='utf-8').write(json.dumps(dict(q=q, opts=o, hit=[(round(s, 2), a) for s, a, _ in hits], pick=k + 1, guess=guess), ensure_ascii=False) + '\n')
            print(stats['n'], 'hit' if not guess else 'GUESS', q[:30], flush=True); time.sleep(5)
        else:
            subprocess.run([ADB, 'shell', 'input', 'tap', '250', '1092']); time.sleep(1.5)  # genre button
            subprocess.run([ADB, 'shell', 'input', 'tap', '450', '875']); time.sleep(2)
    print(dict(stats))

if __name__ == '__main__' and '--auto' in sys.argv:
    battle_loop(int(sys.argv[sys.argv.index('--auto') + 1]))

def go(gx, gy, rec=None, secs=16, wait=0):
    """One call per turn: tap genre (full-res gx,gy), poll until the question is readable, answer at once.
    The model round-trips between separate calls cost seconds; the in-game speed bonus needs an answer within ~4 s.
    wait=S holds the answer until S seconds after the genre tap (slow-answer experiments).
    rec=PREFIX also screen-records the attack (a.sh rec) and starts recording before the answer tap."""
    bank()  # load before the question shows up
    subprocess.run([ADB, 'shell', 'input', 'tap', str(gx), str(gy)]); t0 = time.time()
    k = None; q, o = '', []
    while time.time() - t0 < 8:
        q, o = read_screen()
        if len(q) > 6 and sum(map(bool, o)) >= 3:
            k, hits = choose(q, o)
            if k is not None: break
    if k is None:
        print('Q:', q, 'O:', o, 'pick: None (not tapped)'); return
    y = OPT_Y[k]
    time.sleep(max(0, t0 + wait - time.time()))
    if rec:
        sh = os.path.join(HERE, 'a.sh')
        bash = os.path.join(os.environ.get('ProgramFiles', r'C:\Program Files'), 'Git', 'bin', 'bash.exe')  # plain 'bash' resolves to WSL
        subprocess.Popen([bash, sh, 'rec', rec, str(secs), '450', str(y)]).wait()
    else:
        subprocess.run([ADB, 'shell', 'input', 'tap', '450', str(y)])
    print('Q:', q); print('pick:', k + 1, o[k], f'answered {time.time() - t0:.1f}s after genre tap')

if __name__ == '__main__' and '--go' in sys.argv:
    i = sys.argv.index('--go'); r = sys.argv.index('--rec') if '--rec' in sys.argv else None
    go(int(sys.argv[i + 1]), int(sys.argv[i + 2]), sys.argv[r + 1] if r else None, int(sys.argv[r + 2]) if r and len(sys.argv) > r + 2 and sys.argv[r + 2].isdigit() else 16,
       float(sys.argv[sys.argv.index('--wait') + 1]) if '--wait' in sys.argv else 0)
