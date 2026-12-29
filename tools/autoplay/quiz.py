"""Answer the on-screen 4-choice quiz at a chosen speed.

  python quiz.py look                       read the question on screen, print the answer (no tap)
  python quiz.py run N [--at S] [--shots DIR]   answer N questions in a row in 問答潮 (free practice)
  python quiz.py turn GX GY [--at S]        battle: tap the genre button at GX,GY and answer the question
  python quiz.py learn FILE                 add answers (JSON lines {"q","a"}, or the file the Android app exports) to quiz-learned.jsonl
  python quiz.py reply [N|p]                a watched battle (play.py --watch): answer the question put to you (1-4, p = PASS), then wait for the next one or the end
  python quiz.py book                       learn the answers listed on the open 問答手冊 page (button on the result screen)
  python quiz.py misses                     questions seen without a known answer

--at S = tap S seconds after the four options appear (default 0.3, as fast as it gets is ~0.1).
How it stays steady: the question text shows ~0.5 s before the options, so it is OCR'd and looked up in that gap;
the known answer is then drawn in the game's font and compared with the four options (3 ms each, no OCR).
Banks: the wiki's 48 000 questions (data/, node fetch-quiz.mjs) + quiz-learned.jsonl (answers the wiki lacks)."""
import base64, collections, difflib, itertools, json, os, re, sys, time, unicodedata, zlib
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps
import calc, device
from device import ADB, ocr

HERE = os.path.dirname(os.path.abspath(__file__))
TMP = os.path.join(os.environ['TEMP'], 'wiz'); os.makedirs(TMP, exist_ok=True)
LEARNED = os.path.join(HERE, 'quiz-learned.jsonl')
MISSES = os.path.join(HERE, 'data', 'misses.jsonl')
LOG = os.path.join(HERE, 'data', 'answers.jsonl')
# question text box (from the top of line 1), option centres, line pitch (full-res)
LAYOUT = {'practice': ((40, 643, 860, 823), (1017, 1148, 1279, 1409), 45), 'battle': ((40, 695, 860, 851), (1033, 1163, 1292, 1422), 52)}
PASS = (450, 897)
ASK = os.path.join(HERE, 'data', 'ask')  # while a file of this name + .on exists, unknown questions are put to whoever watches: .json holds the question, .txt takes the number

def shot(path): device.shot().save(path)  # exact screenshot to a file (battle_state, box)

def norm(s): return re.sub(r'[\s\W_]+', '', unicodedata.normalize('NFKC', s)).lower()

# characters OCR takes for one another (counted on 250 screens + the app's exports), every group counts as its first one when questions are compared; the same list is in the app's Bank.kt
ALIKE = '間問閉|麼度麽什|產産|棒榛椿捧|氣氟氰氛|者老考|請講諺譴議諮清请|嬤嬷|傳傅博|力カ|載载|項頂須領|義養|較较教蛟|守宁|關開閱|灣湾|妻麦|黑果黒|茲兹|成戍戌|一ー|騾驟|記紀|將将|真頁|東束|孔乳|酒洒|內内|何伺|戰戦戳|接技|理埋|速連達|涎延|數敦|值偵|減滅|壞壊懷|場揚|盜盗|鶴鹤|漫浸|千干|猴候侯|護讓|烏鳥島|樣様|那邦|現现|境竟|藉籍|天夭|葷第革|春奉|宣宜|板扳|組组|徵黴傲|農震|土士|永承|政攻|住佳|城械|週遇|輪輸|宮宫|構横造|素索|損捐|顆颗|星呈|推准|情倩|約豹|賜腸|撰撲|帶带|虛虚|蛾娥|蟲轟|患惠|狀状|質貿|殼穀|雞雛雖雅|肌肥|躁噪|罪罰|美关|己已|銷鎖|未末|構构'
_alike = {ord(c): g[0] for g in ALIKE.split('|') for c in g[1:]}
def fold(s): return norm(s).translate(_alike)

# ---- question bank -----------------------------------------------------------------------------------------
_bank = None; _segs = []; _wrong = {}  # (question, answer) -> the answer the game proved wrong for it

def segments(q): return [f for x in re.findall('[「『《【]([^「『《【」』》】]*)[」』》】]', q) if (f := fold(x))]

def differs(q, seg, j):
    """Many questions are the same but for the quoted word (「埃」這個字怎麼唸?) or a 不: row j asks something else."""
    neg = lambda s: len(re.findall('[不非無沒]', s)); s = _segs[j]
    if neg(q) != neg(_bank[0][j][0]): return True
    return len(s) == len(seg) and any(difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() < (0.9 if re.fullmatch('[a-z0-9]+', a + b) else 0.51) for a, b in zip(s, seg))

def bank():
    global _bank
    if _bank: return _bank
    rows = [(r['q'], r['a']) for r in _read(LEARNED) if isinstance(r['a'], str)]  # a list = 複選題, see answer_multi
    for kind, q, a in (('四選一', 2, 3), ('每日', 1, 2)):  # rows with a picture (每日, column 3) ask about the picture: no use here
        f = os.path.join(HERE, 'data', f'quiz-{kind}.json')
        if os.path.exists(f): rows += [(r[q], r[a]) for r in json.load(open(f, encoding='utf-8')) if len(r) > a and (kind != '每日' or not ''.join(r[3:]).strip())]
    _wrong.update({(fold(r['q']), r['a']): r['not'] for r in _read(LEARNED) if 'not' in r})
    items = [(fold(q), a) for q, a in rows]; idx = collections.defaultdict(list)
    for j, (q, _) in enumerate(items):
        for g in {q[i:i + 2] for i in range(len(q) - 1)}: idx[g].append(j)
    _segs.extend(segments(q) for q, _ in rows); _bank = (items, idx); return _bank

def _learn(q, a):
    items, idx = bank(); _segs.append(segments(q)); q = fold(q); items.append((q, a))
    for g in {q[i:i + 2] for i in range(len(q) - 1)}: idx[g].append(len(items) - 1)

def lookup(q, n=5):
    """[(score, answer, bank question)], best first: n of them, and all that may be the same question (「選項中,哪個字是食物?」 is many)."""
    if c := calc.answers(q): return [(1.0, a, 'calc') for a in c]
    items, idx = bank(); seg = segments(q); qn = fold(q); cnt = collections.Counter()
    for g in {qn[i:i + 2] for i in range(len(qn) - 1)}:
        post = idx.get(g, ())
        for j in post: cnt[j] += (1 + len(post)) ** -0.5
    sm = difflib.SequenceMatcher(None, '', qn, autojunk=False); best = []
    for j, _ in cnt.most_common(60): sm.set_seq1(items[j][0]); s = sm.ratio(); best.append((min(s, 0.79) if 0.79 < s < 1 and differs(qn, seg, j) else s, j))
    best.sort(key=lambda b: (-b[0], (items[b[1]][0], items[b[1]][1]) not in _wrong, b[1]))
    return [(s, items[j][1], items[j][0]) for k, (s, j) in enumerate(best) if k < n or s >= 0.8]

# ---- reading the screen ------------------------------------------------------------------------------------
def grab(): return device.view(640, 1510)  # question and options

def layout(im):
    """'practice' / 'battle', or None when this is not a question screen (then nothing may be tapped: it could be any dialog).
    All four white option buttons with their gold rims must be where that screen has them."""
    a = np.asarray(im.convert('L')).astype(int)[:, 175:215].mean(axis=1)
    for k, (_, ys, _) in LAYOUT.items():
        if all(a[y - 38:y + 39].min() > 235 and a[y - 66:y - 40].min() < 215 and a[y + 40:y + 66].min() < 215 for y in ys): return k

def text_mask(im, box): return np.asarray(im.crop(box).convert('RGB')).min(axis=2) > 165  # white text only, not the orange 正確 stamp

def option_crops(im, lay): return [im.crop((160, y - 34, 800, y + 34)) for y in LAYOUT[lay][1]]

def ink(crop):
    a = 255 - np.asarray(crop.convert('L')).astype(float); a[a < 70] = 0
    ys, xs = np.where(a > 110)
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1] if len(xs) >= 12 else None

def read_question(im, lay):
    """OCR line by line: Windows OCR reads a multi-line block as vertical text."""
    box = im.crop(LAYOUT[lay][0]); m = text_mask(im, LAYOUT[lay][0]); h = LAYOUT[lay][2]
    rows = [y for y in range(0, box.height - h + 1, h) if m[y:y + h].sum() > 60]
    lines = [Image.new('RGB', (box.width + 40, h + 40), box.getpixel((2, 2))) for _ in rows]  # with less margin OCR takes a line for vertical text
    for y, l in zip(rows, lines): l.paste(box.crop((0, y, box.width, y + h - 2)), (20, 20))
    return ''.join(l['text'] for r in ocr(lines) for l in r)

_font = _latin = None  # the game writes Latin letters, digits and tone marks in Roboto (adb pull /system/fonts/Roboto-Regular.ttf data/)

def drawn(text):
    global _font, _latin
    if _font is None: _font = ImageFont.truetype(r'C:\Windows\Fonts\NotoSansTC-VF.ttf', 40); _font.set_variation_by_axes([400])
    if _latin is None: f = os.path.join(HERE, 'data', 'Roboto-Regular.ttf'); _latin = ImageFont.truetype(f, 40) if os.path.exists(f) else _font
    im = Image.new('L', (44 * len(text) + 40, 80), 255); d = ImageDraw.Draw(im); x = 10
    for c, g in itertools.groupby(text, lambda c: ord(c) < 0x2190): t = ''.join(g); f = _latin if c else _font; d.text((x, 55), t, font=f, fill=0, anchor='ls'); x += f.getlength(t)
    return ink(im)

def _fit(a, size): return np.asarray(Image.fromarray(a.astype('uint8')).resize(size)).astype(float)

def _corr(x, y):
    x, y = x - x.mean(), y - y.mean()
    return max(0.0, float((x * y).sum() / np.sqrt((x * x).sum() * (y * y).sum() + 1e-9)))

WIDE = {0x20: 0x3000} | {c: c + 0xfee0 for c in range(0x21, 0x7f)}  # the game shows Latin letters, digits and spaces full-width

def pack(a):
    """Option picture -> text, for answers OCR cannot read ('img:WIDTH:base64' of the 32 px high picture)."""
    w = max(8, round(32 * a.shape[1] / a.shape[0])); bits = np.packbits(_fit(a, (w, 32)) > 110)
    return f'img:{w}:' + base64.b64encode(zlib.compress(bits.tobytes(), 9)).decode()

def pictures(text):
    if text.startswith('img:'):
        _, w, d = text.split(':'); n = int(w) * 32
        return [np.unpackbits(np.frombuffer(zlib.decompress(base64.b64decode(d)), 'uint8'))[:n].reshape(32, int(w)) * 255.0]
    if re.search('[ㄅ-ㄩ]', text): text = text.replace('一', 'ㄧ')  # the banks write the phonetic ㄧ as the wider 一
    half = unicodedata.normalize('NFKC', text); v = (text, half, half.translate(WIDE))  # and the ・ in a name mostly as a narrow ·
    return [a for a in map(drawn, dict.fromkeys(v + tuple(t.replace('・', '·') for t in v))) if a is not None]

def similarity(text, targets):
    """How much each option picture looks like `text` drawn in the game's font, 0..1."""
    return max((_similar(a, targets) for a in pictures(text)), key=max, default=[0.0] * len(targets)) if text else [0.0] * len(targets)

def _similar(a, targets):
    ra = a.shape[1] / a.shape[0]; out = []
    for t in targets:
        rt = t.shape[1] / t.shape[0] if t is not None else 0
        out.append(_corr(_fit(a, (z := (max(24, int(32 * rt)), 32))), _fit(t, z)) * min(ra, rt) / max(ra, rt) if rt else 0.0)
    # options that differ in one character (一氧化碳／一氧化硫): decide on the pixels where they differ; too close to call (tone marks ˊ／ˋ) = not sure
    near = [i for i, v in enumerate(out) if v > max(out) - 0.25 and v > 0.4]
    if len(near) > 1:
        size = (max(24, int(32 * ra)), 32); pics = np.stack([_fit(targets[i], size) for i in near]); w = pics.std(axis=0); w = w > max(20, w.max() * 0.4)
        if w.sum() > 20:
            x = _fit(a, size)[w]; c = [_corr(x, p[w]) for p in pics]; top = max(c)
            for i, v in zip(near, c): out[i] *= 1 if v == top else 0.95 if v > top - 0.2 else 0.75 * min(1, (0.3 + v) / (0.3 + top))
    return out

def choose(hits, inks, crops=None):
    """hits from lookup(), option pictures -> (index or None, how sure 0..1). OCR only when the drawing is not decisive."""
    if hits and hits[0][2] == 'calc':  # the right reading is the one whose answer is an option; two such: not sure
        fit = {v.index(max(v)): max(v) for h in hits if max(v := similarity(h[1], inks)) >= 0.6 and max(v) - sorted(v)[-2] > 0.1}
        return next(iter(fit.items())) if len(fit) == 1 else (None, 0)
    hits = [h for h in hits if h[0] >= 0.55]
    best = (0, None, 1); key = lambda a: norm(a) or a; wrong = set()
    for s, ans, q in hits:
        if s < hits[0][0] - 0.15 or best[0] >= 0.5 and s < best[2]: break  # a less similar question does not overrule one that fits
        if key(ans) in wrong: continue
        v = similarity(ans, inks); o = sorted(v)
        sure = s * o[-1] * (1 if o[-1] - o[-2] > 0.12 else 0.5)
        if sure > best[0]: best = (sure, v.index(o[-1]), s)
        if sure >= 0.3 and (q, ans) in _wrong: wrong.add(key(_wrong[q, ans]))  # only when the corrected answer is on the screen: 「下列何者正確?」 is many questions
    if best[2] < 0.8: best = (min(best[0], 0.49), best[1])  # the pick came from a less similar question than hits[0]: never sure
    if best[0] >= 0.42 or not hits or crops is None: return (best[1] if best[0] >= 0.3 else None), best[0]
    texts = [''.join(l['text'] for l in r) for r in ocr([c.resize((c.width * 2, c.height * 2)) for c in crops])]
    v = [difflib.SequenceMatcher(None, norm(hits[0][1]) or hits[0][1], norm(t) or t).ratio() for t in texts]
    k = max(range(4), key=v.__getitem__)
    if v[k] >= 0.5: return k, hits[0][0] * v[k]
    return (best[1] if best[0] >= 0.3 else None), best[0]

# ---- answering ---------------------------------------------------------------------------------------------
def append(path, rec):
    with open(path, 'a', encoding='utf-8') as f: f.write(json.dumps(rec, ensure_ascii=False) + '\n')

def _repeated(a):
    """The same word four times in a row: Windows OCR skips a lone character but reads this."""
    a = 255 - a; w = a.shape[1] + 14; t = np.full((a.shape[0] + 40, w * 4 + 40), 255.0)
    for i in range(4): t[20:20 + a.shape[0], 20 + i * w:20 + i * w + a.shape[1]] = a
    im = Image.fromarray(t.astype('uint8')); return im.resize((im.width * 2, im.height * 2))

def words(crops):
    """[(text read as it is, text read from four copies)] for pictures of a few characters each."""
    pad = [ImageOps.expand(c.convert('RGB'), 20, c.convert('RGB').getpixel((1, 1))) for c in crops]
    one = ocr([c.resize((c.width * 2, c.height * 2)) for c in pad]); four = ocr([_repeated(ink(c)) for c in crops]); join = lambda r: ''.join(l['text'] for l in r)
    return [(join(a), (t := join(b))[:len(t) // 4]) for a, b in zip(one, four)]

def option_text(crops):
    """OCR of the four options; each text is checked by drawing it, '' = not sure."""
    out = []
    for c, (one, four) in zip(crops, words(crops)):
        cand = {one, four} | {one.translate(str.maketrans(k, v)) for k, v in (('工丄丨', '111'), ('=', '三'), ('工', '1'), ('囗冩卩〇', '口寫阝○'), ('十', '+'))}
        best = max(cand, key=lambda t: similarity(t, [ink(c)])[0]); out.append(best if similarity(best, [ink(c)])[0] >= 0.6 else '')
    return out

def read_book(im):
    """The open page of 問答手冊 (button on the result screen): [(question, right answer)]."""
    a = np.asarray(im.convert('RGB')).astype(int)[340:1250, 95:100]; tag = np.flatnonzero(np.diff(np.r_[0, ((a.max(axis=2) < 110).mean(axis=1) > 0.7).astype(int), 0]))
    tags = [(340 + p, 340 + q) for p, q in zip(tag[::2], tag[1::2]) if q - p >= 24]; out = []; top = 345  # the dark 答對 label left of every answer
    for p, q in tags:
        lines = ocr([(c := im.crop((86, top, 834, p - 8))).resize((c.width * 2, c.height * 2))])[0]; c = im.crop((178, p - 4, 694, q + 4)); one, four = words([c])[0]; a = option_text([c])[0] or re.sub('=(?=[\u4e00-\u9fff])', '三', one or four)
        out.append((''.join(l['text'] for l in sorted(lines, key=lambda l: l['y'])).translate(str.maketrans('丨亅', '「」')), a)); top = q + 14
    return out

def learn_page(im):
    """Learn every question of a 問答手冊 page whose answer the bank lacks or has differently -> how many."""
    n = 0
    for q, a in read_book(im):
        if re.search(r'選出\d個', q): continue  # 複選題: learned while playing, the answers are not kept apart here
        h = lookup(q); new = bool(a) and readable(q) and not (h and h[0][0] > 0.9 and any(norm(x[1]) == norm(a) for x in h if x[0] > h[0][0] - 0.03)); print('NEW  ' if new else 'known', q, '->', a or '(unreadable)')
        if new: append(LEARNED, dict(q=q, a=a)); _learn(q, a); n += 1
    return n

def book():
    """From the result screen: open 問答手冊, learn from both tabs, close it.
    shortcut: reads the first page of a tab (6 questions), turn pages once a stage with more questions needs it."""
    paper = lambda im: (p := np.asarray(im.crop((52, 400, 72, 1240)).convert('RGB')).astype(float), m := np.median(p, axis=(0, 1))) and (abs(p - m).max(axis=2) < 40).mean() > 0.6 and m[0] > 190 > m[2]  # the left margin: blank paper, with a PASS stamp here and there
    im = device.shot()
    if not paper(im):
        if '手冊' not in ''.join(l['text'] for l in ocr([im.crop((80, 420, 310, 490))])[0]): raise SystemExit('open the result screen (or 問答手冊) first')
        for _ in range(3):  # the first taps only hurry the counting figures along
            device.tap(194, 455); time.sleep(2)
            if paper(im := device.shot()): break
        else: raise SystemExit('問答手冊 did not open')
    n = 0
    for x in (226, 470): device.tap(x, 125); time.sleep(1); n += learn_page(device.shot())
    time.sleep(0.5); device.tap(450, 1386); time.sleep(1.5); print(n, 'learned')

def options_on(im, lay):
    """The four option pictures when the buttons are in place and all have text, else None."""
    if layout(im) != lay: return None
    inks = [ink(c) for c in option_crops(im, lay)]
    return inks if all(k is not None for k in inks) else None

def answer(lay, at=0.3, timeout=10, shots=None, skip=False):
    """Wait for a question, answer it `at` seconds after its options appear. None when no question comes up.
    skip = press PASS when the answer is not known ('always' = also when it is): it costs no turn and the game shows the right option.
    'wrong' = take a wrong option on purpose: nobody attacks. 'ask' = put an unknown question to whoever watches; PASS when they say so or say nothing."""
    t0 = last = time.perf_counter(); q = hits = before = t_text = t_opt = None; looks = 0
    while True:
        t = time.perf_counter()
        if t - t0 > timeout: return None
        im = grab()
        if lay == 'battle' and len(on := multi_slots(im)) >= 4:  # the six buttons come up empty first
            if all(ink(c) is not None for c in slot_crops(im, on)): return answer_multi(at, (last + t) / 2, skip)
            last = t; continue
        inks = options_on(im, lay); m = text_mask(im, LAYOUT[lay][0])
        if inks and t_opt is None: t_opt = (last + t) / 2 if last > t0 else t  # they came up between the last two pictures
        if not inks: last = t; t_opt = None
        if q is None and m.sum() > 250:
            t_text = t_text or t
            if inks or (before is not None and (m ^ before).sum() < 0.02 * m.sum()):
                q = read_question(im, lay)
                if len(norm(q)) < 4: q = None
                else: hits = lookup(q)
        before = m
        if q is None or not inks: continue
        crops = option_crops(im, lay); k, sure = choose(hits, inks)
        if k is not None and sure >= 0.5: break
        looks += 1
        if looks == 1: continue  # the text may still have been fading in: look again before the slow way
        im = device.shot(); q2 = read_question(im, lay); h2 = lookup(q2); crops = option_crops(im, lay)
        if h2 and (not hits or h2[0][0] > hits[0][0]): q, hits = q2, h2
        k, sure = choose(hits, [ink(c) for c in crops], crops); break
    ready = time.perf_counter() - t_opt; known = k is not None and hits[0][0] >= 0.8 and sure >= 0.5  # question match below 0.8: 3 of 6 right; option match below 0.5: 3 of 10; above both 364 of 371
    like = hits[0][1] if k is not None else None
    wrong, may_pass = skip == 'wrong', skip == 'ask'; skip = not wrong and not may_pass and (skip == 'always' or skip and not known); asked = None
    if not (skip or wrong or known and sure >= 0.7) and (may_pass or os.path.exists(ASK + '.on')):  # 0.5-0.7: 31 of 36 right, so worth a look
        asked = ask(q, [o or '?' + w[0] for o, w in zip(option_text(crops), words(crops))], t_opt + 17, like, k, may_pass, im)
        skip = asked == 'p' or asked is None and may_pass and not known
    k = -1 if skip else asked if isinstance(asked, int) else guess(q) if k is None else k
    if wrong: k = (k + 1) % 4
    time.sleep(max(0, t_opt + at - time.perf_counter()))
    device.tap(*(PASS if skip else (450, LAYOUT[lay][1][k]))); took = time.perf_counter() - t_opt
    rec = dict(q=q, hit=round(hits[0][0], 2) if hits else 0, a=like, pick=k + 1, known=known, sure=round(sure, 2),
               ready=round(ready, 3), took=round(took, 3), text_lead=round(t_opt - t_text, 3), mode=lay)
    if asked is not None: rec['asked'] = True
    if not known: rec['opts'] = option_text(crops)
    if skip: rec['passed'] = True
    if shots: os.makedirs(shots, exist_ok=True); im.save(os.path.join(shots, f'{time.strftime("%H%M%S")}.png'))
    rec['_crops'] = crops
    return rec

# ---- 複選題: 請選出N個答案 among six options. The wiki has none of these, so everything known was learned here -------
SLOTS = [(x, y) for y in (1132, 1254, 1374) for x in (264, 636)]

def multi_slots(im):
    a = np.asarray(im.convert('RGB')).astype(int).min(axis=2)
    return [k for k, (x, y) in enumerate(SLOTS) if a[y - 8:y + 13, x - 104:x - 90].min() > 235 and a[y - 60:y - 46, x - 60:x + 60].mean() < 120]

def slot_crops(im, on): return [im.crop((x - 86, y - 28, x + 87, y + 28)) for x, y in (SLOTS[k] for k in on)]

def wanted(im):
    """How many options to pick: the round holes in the red plaque under the question."""
    hole = np.asarray(im.crop((300, 1004, 600, 1005)).convert('RGB'))[0, :, 0] < 70; on = np.flatnonzero(np.diff(np.r_[0, hole.astype(int), 0]))
    return int(((on[1::2] - on[::2]) > 25).sum())

def answer_multi(at, t_opt, skip=False):
    for _ in range(5):
        im = device.shot(); q = read_question(im, 'battle')
        if wanted(im) and len(norm(q)) > 5: break  # still fading in otherwise
    q = re.sub(r'[?？].*', '?', q)  # without the 請選出N個答案 line
    on = multi_slots(im); crops = slot_crops(im, on); inks = [ink(c) for c in crops]
    n = wanted(im); key = norm(q)
    old = [(difflib.SequenceMatcher(None, key, norm(r['q'])).ratio(), r) for r in _read(LEARNED) if isinstance(r['a'], list)]
    hit, known = max(old, key=lambda o: o[0], default=(0, None)); pick = []
    if hit > 0.85:
        for a in known['a']: v = similarity(a, inks); pick += [int(np.argmax(v))] if max(v) > 0.4 else []
    full = len(set(pick)) == n
    pick = (list(dict.fromkeys(pick)) + [k for k in range(len(on)) if k not in pick])[:n]  # shortcut: the rest is a plain guess
    ready = time.perf_counter() - t_opt; time.sleep(max(0, at - ready))
    wrong = skip == 'wrong'; skip = not wrong and (skip == 'always' or skip and not full)
    if wrong: pick = [k for k in range(len(on)) if k not in pick][:n]
    if skip: device.tap(*PASS)
    else:
        for k in pick: device.tap(*SLOTS[on[k]]); time.sleep(0.1)
    return dict(passed=skip, q=q, hit=round(hit, 2), a=known['a'] if full else None, pick=[on[k] + 1 for k in pick], known=full, ready=round(ready, 3), took=round(time.perf_counter() - t_opt, 3), mode='複選題', _crops=crops, _on=on)

def multi_right(im):
    """After the tap the right options keep a red rim; wrong picks turn blue, the rest goes."""
    if multi_slots(im): return []  # white buttons left: not judged yet, the red ones are only the picks
    a = np.asarray(im.convert('RGB')).astype(int); red = (a[..., 0] > 170) & (a[..., 1] < 70) & (a[..., 2] < 70)
    return [k for k, (x, y) in enumerate(SLOTS) if all(red[y0:y0 + 14, x - 70:x + 70].any(axis=0).mean() > 0.8 for y0 in (y - 44, y + 30))]

def save_multi(rec, wait=1.8):
    """Learn all right options."""
    end = time.perf_counter() + wait; prev = right = None; crops, on = rec.pop('_crops'), rec.pop('_on'); n = len(rec['pick'])
    while time.perf_counter() < end and right is None:
        now = multi_right(grab()); right = now if len(now) == n and now == prev else None; prev = now
    rec['correct'] = None if right is None or rec['passed'] else sorted(k + 1 for k in right) == sorted(rec['pick']); rec['t'] = time.strftime('%F %T'); append(LOG, rec)
    if right and all(k in on for k in right) and not (rec['known'] and rec['correct']):
        c = [crops[on.index(k)] for k in right]; append(LEARNED, dict(q=rec['q'], a=[t or pack(ink(x)) for t, x in zip(option_text(c), c)]))
    return rec

def ask(q, opts, until, bank=None, k=None, may_pass=False, im=None):
    """Put a question to the person (or agent) watching -> option 0-3, 'p' (PASS), or None when no reply comes in time (the game gives 20 s)."""
    if os.path.exists(ASK + '.txt'): os.remove(ASK + '.txt')
    if im: im.crop((0, 640, 900, 1500)).resize((540, 516)).save(ASK + '.png')  # for options the OCR could not read
    with open(ASK + '.tmp', 'w', encoding='utf-8') as f: json.dump(dict(q=q, opts=opts, bank=bank, pick=None if k is None else k + 1, may_pass=may_pass, seconds=round(until - time.perf_counter())), f, ensure_ascii=False)
    os.replace(ASK + '.tmp', ASK + '.json')
    try:
        while time.perf_counter() < until:
            t = open(ASK + '.txt').read().strip() if os.path.exists(ASK + '.txt') else ''
            if t in ('1', '2', '3', '4'): return int(t) - 1
            if t == 'p' and may_pass: return t
            time.sleep(0.05)
    finally: os.remove(ASK + '.json')

def reply(what=None, limit=100):
    """The watching side: hand in the answer, then wait for the next question ('...' = still nothing after `limit` seconds) or the end of the run."""
    if what:
        if not os.path.exists(ASK + '.json'): return 'too late: no question is waiting'
        with open(ASK + '.txt', 'w') as f: f.write(what)
        end = time.time() + 3
        while os.path.exists(ASK + '.json') and time.time() < end: time.sleep(0.02)
    end = time.time() + limit; early = time.time() + (0 if what else 8)  # the battle may still be starting
    while time.time() < end:
        try: return open(ASK + '.json', encoding='utf-8').read()
        except (FileNotFoundError, PermissionError): pass
        if os.path.exists(ASK + '.on'): early = 0
        elif time.time() > early: return 'END'
        time.sleep(0.05)
    return '...'

def guess(q):
    """Question not in the bank: any option not already seen to be wrong."""
    n = norm(q); wrong = {r['pick'] for r in _read(MISSES) if r.get('correct') is False and difflib.SequenceMatcher(None, n, norm(r['q'])).ratio() > 0.9}
    return next((i for i in range(4) if i + 1 not in wrong), 0)

def _read(path): return [json.loads(l) for l in open(path, encoding='utf-8')] if os.path.exists(path) else []

BALL = np.array([(190, 40, 200), (60, 160, 50), (20, 110, 200), (225, 110, 30)])  # number balls 1-4

def marked(im):
    """The option with the red target on it, or None. In battle the rows slide down after the tap, so go by the ball left of the target."""
    a = np.asarray(im.convert('RGB')).astype(int); red = (a[..., 0] > 200) & (a[..., 1] < 110) & (a[..., 2] < 90); rows = red[960:1510, 170:280].sum(axis=1) > 6
    on = np.flatnonzero(np.diff(np.r_[0, rows.astype(int), 0])); runs = [(960 + p, 960 + q) for p, q in zip(on[::2], on[1::2]) if q - p > 40]
    if len(runs) != 1 or runs[0][1] - runs[0][0] > 120: return None
    y = sum(runs[0]) // 2; ball = a[y - 30:y + 30, 72:136].reshape(-1, 3); ball = ball[ball.max(axis=1) - ball.min(axis=1) > 90]
    if len(ball) < 600: return None
    d = [np.median(abs(ball - b).sum(axis=1)) for b in BALL]; return int(np.argmin(d))

def verdict(lay, wait=1.2):
    """After the tap: the game stamps the right option with a red target -> its index (None when not shown)."""
    end = time.perf_counter() + wait; prev = seen = None
    while time.perf_counter() < end:
        on = marked(grab()); seen = seen if on is None else on
        if on is not None and on == prev: return on  # two frames: the 正解 letters fly across the options first
        prev = on
    return seen

def wait_gone(lay, timeout=6):
    """Until the answered question has left the screen (its text stays up ~1 s under the 正確 stamp)."""
    end = time.perf_counter() + timeout
    while time.perf_counter() < end and any(ink(c) is not None for c in option_crops(grab(), lay)): time.sleep(0.02)

def readable(q): return len(norm(q)) >= 6 and len(re.findall('[\u4e00-\u9fff]', q)) >= len(q) * 0.5

def save(rec, right):
    """Log the answer. The game always shows the right option, so a question the bank lacks (or has wrong) is learned here."""
    crops = rec.pop('_crops')
    rec['correct'] = None if right is None or rec.get('passed') else right + 1 == rec['pick']; rec['t'] = time.strftime('%F %T')
    append(LOG, rec)
    if not rec['known'] or rec['correct'] is False:
        o = rec.get('opts') or option_text(crops)
        if right is not None and readable(rec['q']): a = o[right] or pack(ink(crops[right])); append(LEARNED, dict(q=rec['q'], a=a)); _learn(rec['q'], a)
        else: append(MISSES, dict(q=rec['q'], opts=o, pick=rec['pick'], correct=rec['correct'], bank=rec['a'], t=rec['t']))
    return rec

def run(n, at=0.3, shots=None):
    bank(); device._shell(); device.ocr([Image.new('L', (60, 40), 255)]); done = []
    for i in range(n):
        rec = answer('practice', at, shots=shots)
        if rec is None: print('no question on screen; stopping'); break
        right = verdict('practice'); save(rec, right); done.append(rec); wait_gone('practice')
        print(i + 1, 'known' if rec['known'] else 'GUESS', {True: 'OK', False: 'WRONG', None: '?'}[rec['correct']], f"{rec['took']:.2f}s (ready {rec['ready']:.2f})", rec['q'][:30], '->', rec['a'], flush=True)
    summary(done)
    return done

def summary(d):
    if not d: return
    t = sorted(r['took'] for r in d); r = sorted(r['ready'] for r in d)
    print(f"{len(d)} questions, known {sum(x['known'] for x in d)}, right {sum(x['correct'] is True for x in d)}; seconds after options: "
          f"min {t[0]:.2f} median {t[len(t) // 2]:.2f} max {t[-1]:.2f}; ready at median {r[len(r) // 2]:.2f} max {r[-1]:.2f}")

def turn(gx, gy, at=0.3, skip=False):
    """One battle turn: tap the genre button, answer its question."""
    bank(); device._shell(); device.ocr([Image.new('L', (60, 40), 255)])
    device.tap(gx, gy); rec = answer('battle', at, skip=skip)
    if rec: save_multi(rec) if '_on' in rec else save(rec, verdict('battle', 1.4))
    return rec

def learn(path):
    key = lambda r: (norm(r['q']), str(r['a']), r.get('not')); have = {key(r) for r in _read(LEARNED)}; n = 0  # with the answer: 「下列何者正確?」 is many questions
    for r in _read(path):
        if r.get('a') and key(r) not in have: append(LEARNED, {k: r[k] for k in ('q', 'a', 'opts', 'not') if k in r}); have.add(key(r)); n += 1  # the options are for the wiki later
    print(f'{n} answers added, {len(have)} learned in total')

if __name__ == '__main__':
    arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'look':
        im = grab(); lay = layout(im)
        if not lay: sys.exit('no question on screen')
        q = read_question(im, lay); h = lookup(q); c = option_crops(im, lay)
        k, sure = choose(h, [ink(x) for x in c], c); print(lay, q, [(round(s, 2), a) for s, a, _ in h[:3]], 'pick', None if k is None else k + 1, round(sure, 2))
    elif cmd == 'run': run(int(sys.argv[2]), float(arg('--at', 0.3)), arg('--shots'))
    elif cmd == 'turn':
        r = turn(int(sys.argv[2]), int(sys.argv[3]), float(arg('--at', 0.3))); print(json.dumps(r, ensure_ascii=False) if r else 'no question')
    elif cmd == 'learn': learn(sys.argv[2])
    elif cmd == 'reply': print(reply(sys.argv[2] if len(sys.argv) > 2 else None))
    elif cmd == 'book': book()
    elif cmd == 'misses':
        for r in _read(MISSES): print(json.dumps(r, ensure_ascii=False))
    else: sys.exit(__doc__)
