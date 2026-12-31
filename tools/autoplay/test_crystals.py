"""python test_crystals.py: the parts of crystals.py that do not need the emulator, on pictures taken from it (crystals/test/)"""
import os, tempfile
import numpy as np
from PIL import Image
import crystals as c
I = lambda n: Image.open(os.path.join(c.HERE, 'crystals', 'test', n + '.jpg'))

# which page is it
assert c.home(I('group')) and c.home(I('dark')) and c.menu(I('group')) and not c.home(I('list')) and not c.menu(I('lost'))
# lists of past events: every icon and every row
assert len(c.icons(I('list'))) == 6
R = c.rows(I('series')); assert len(R) == 6 and all(abs(b[0] - a[0] - 167.5) < 3 for a, b in zip(R, R[1:])) and c.rows(Image.new('RGB', (900, 1600), (225, 215, 190))) == []
assert max(np.max(a[1] @ b[1][0]) for a in R for b in R if a is not b) < .85 and c.like(R[2][1], [dict(h=list(R[2][1][0]))], .93) is not None
assert c.like(np.array([c.thumb(I('series'), R[2][0] + k) for k in range(-4, 5)]), [c.thumb(I('series'), R[2][0] + 3)], .93) is not None  # found again although the list stands some pixels higher
# banners of a group: the tag 故事 makes a story, the tag 活動 or no tag at all a battle
B = c.banners(I('group')); assert [bool(s) for y, done, s in B] == [False, True]
im = I('group').convert('RGB'); y = B[1][0] + 40; im.paste((150, 40, 20), (120, y, 215, y + 26)); assert [bool(s) for *_, s in c.banners(im)] == [False, False]
# finished events are left alone
assert [c.complete(I('finished'), y) for y, h in c.rows(I('finished'))] == [True] * 5 and not any(c.complete(I('series'), y) for y, h in R)
# crystal among the rewards
assert c.gem(I('rewards')) > .85 > c.gem(I('list')) and c.gem(I('group')) < .85
# the tabs are tapped only on this page: on a list the same places are stories (9 crystals missed, 2026-12-30)
assert c.rewards_page(I('rewards')) and not any(c.rewards_page(I(n)) for n in ('list', 'group', 'series', 'finished'))
# windows about spending crystals: nothing may be pressed
for s in ('接續遊戲要消耗1個水晶接關嗎?', '水晶不足要儲值嗎', '使用5個水晶轉蛋', '要購買水晶嗎'):
    try: c.guard(s); raise SystemExit('not guarded: ' + s)
    except c.Guard: pass
c.guard('通關獎勵水晶1個已送達禮物盒')
# which events are opened: not done here, not known to be empty; one whose stories the test account had read before counts as paying
v = [c.norm(np.random.default_rng(k).normal(size=296)) for k in range(5)]; e = lambda k, n, b=0: dict(h=list(v[k]), crystals=n, before=b)
known = [e(0, 3), e(1, 0), e(2, 0, 1), e(3, 3)]
assert [c.wanted([e(3, 3)], known, False)(h) for h in v] == [True, False, True, False, True]
assert [c.wanted([], known, True)(h) for h in v] == [False] * 4 + [True]
assert [c.wanted([e(3, 3)], known + [e(4, 1)], False, True)(h) for h in v] == [True, False, False, False, False]  # first round: only what pays well
# goes on after a failure: once as it is, then with a new login; the last failure is not swallowed
log = []; c.login = lambda: log.append('login'); c.time.sleep = lambda s: None
def f():
    log.append('f')
    if len(log) < 4: raise c.Stop('x')
    return 7
assert c.again(f) == 7 and log == ['f', 'f', 'login', 'f']
def g(): raise c.Guard('x')
try: c.again(g); raise SystemExit('swallowed')
except c.Guard: pass
# the window 已略過故事 on black is not loading (the first new account hung there, 2026-12-30); a black page is
from PIL import Image
skipped = Image.open(os.path.join(c.HERE, 'crystals', 'test', 'skipped.jpg')); assert not c.loading(skipped) and 960 < c.ok_button(skipped) < 1010 and c.loading(Image.new('RGB', skipped.size))
# a list still loading is waited for, one that stays empty is a failure: it was once taken for "every event has been seen"
shown = iter([[], [], [1]]); c.look = lambda: None; c.still = lambda *a: None; c.filled(lambda im: next(shown))
try: c.filled(lambda im: [], .05); raise SystemExit('empty list accepted')
except c.Stop: pass
# the list on disk is whole and readable
with tempfile.TemporaryDirectory() as t:
    p = os.path.join(t, 'a.json'); assert c.load(p) == []; c.save(p, known); assert c.load(p)[2]['before'] == 1 and os.listdir(t) == ['a.json']
print('ok')
