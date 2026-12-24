"""Card icons: download every wiki card icon once -> small index, then match in-game tiles against it.
usage: python icons.py        (build / update data/icons.npz; run `node sim/tools/wiki-cards.js` first. Resumable.)"""
import concurrent.futures as cf, hashlib, http.client, io, json, os, threading, time, urllib.parse
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CARDS = os.path.join(HERE, '..', '..', 'sim', 'data', 'wiki', 'allcards.json')
INDEX = os.path.join(HERE, 'data', 'icons.npz')
UA = 'mystic-wiz-guide/0.1 (personal strategy notes; https://nekowiz.fandom.com/zh)'
N = 32
_net = threading.local()

def cards(): return json.load(open(CARDS, encoding='utf-8'))

def feat(im): return np.asarray(im.convert('RGB').resize((N, N), Image.BOX), dtype=np.uint8)

def fetch(name):
    n = name.strip().replace(' ', '_'); n = n[0].upper() + n[1:]; h = hashlib.md5(n.encode()).hexdigest()
    u = f'/nekowiz/images/{h[0]}/{h[:2]}/{urllib.parse.quote(n)}/revision/latest?path-prefix=zh'
    for k in range(4):
        try:
            if not getattr(_net, 'c', None): _net.c = http.client.HTTPSConnection('static.wikia.nocookie.net', timeout=20)  # kept open: 8 connections in all
            _net.c.request('GET', u, headers={'User-Agent': UA}); r = _net.c.getresponse(); b = r.read()
            if r.status == 404: return None  # the wiki has no icon for this card
            if r.status == 200:
                im = Image.open(io.BytesIO(b)).convert('RGBA'); bg = Image.new('RGBA', im.size, (0, 0, 0, 255)); bg.alpha_composite(im); return feat(bg)
        except Exception: _net.c = None
        time.sleep(1 + 2 * k)
    raise RuntimeError(name)

def build():
    have = {}
    if os.path.exists(INDEX):
        z = np.load(INDEX); have = dict(zip(z['names'].tolist(), z['feats']))
    want = sorted({c['icon'] for c in cards().values() if c.get('icon')} - set(have)); miss = bad = 0
    def save(): np.savez_compressed(INDEX, names=np.array(list(have)), feats=np.array(list(have.values()), dtype=np.uint8))
    with cf.ThreadPoolExecutor(8) as ex:
        fut = {ex.submit(fetch, n): n for n in want}
        for i, f in enumerate(cf.as_completed(fut), 1):
            try:
                r = f.result()
                if r is None: miss += 1
                else: have[fut[f]] = r
            except RuntimeError: bad += 1
            if i % 1000 == 0: save(); print(i, '/', len(want), flush=True)
    save(); print(f'{len(have)} icons; {miss} not on wiki, {bad} failed (rerun to retry)')

# Tile areas the game draws over: AS-type label / New! / +200 (top), cost digits (bottom left), favourite star (bottom right)
MASK = np.ones((N, N), bool); MASK[:9, 9:] = False; MASK[24:, :11] = False; MASK[21:31, 20:31] = False

def _unit(a):
    v = np.asarray(a, np.float32)[:, MASK].reshape(len(a), -1); v = v - v.mean(1, keepdims=True); return v / (np.linalg.norm(v, axis=1, keepdims=True) + 1e-6)

class Matcher:
    """Correlation, so a darkened (favourite) tile matches as well as a normal one."""
    def __init__(self):
        z = np.load(INDEX); by = {}; self.cards = cards()
        for i, c in self.cards.items(): by.setdefault(c.get('icon'), []).append(i)
        self.ids = [by.get(n, []) for n in z['names'].tolist()]; self.f = _unit(z['feats'])

    def match(self, tiles):
        """-> [(ids of every card with that same icon, correlation, lead over the best card with another name)]"""
        out = []
        for row in _unit(np.array(tiles)) @ self.f.T:
            k = np.argsort(-row)[:30]; top = {self.cards[i]['name'] for i in self.ids[k[0]]}
            near = [j for j in k if row[j] >= row[k[0]] - (.012 if top & {self.cards[i]['name'] for i in self.ids[j]} else .003)]
            ids = sorted({i for j in near for i in self.ids[j]}, key=int); names = {self.cards[i]['name'] for i in ids}
            other = next((row[j] for j in k if j not in near and not names & {self.cards[i]['name'] for i in self.ids[j]}), 0)
            out.append((ids, float(row[k[0]]), float(row[k[0]] - other)))
        return out

if __name__ == '__main__': build()
