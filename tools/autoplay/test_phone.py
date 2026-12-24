"""python test_phone.py - offline checks of phone_gifts.py and phone_cards.py (no phone, no icon index needed)"""
import numpy as np
import phone_cards as c, phone_gifts as g

# ---------- gift list: 20 rows, scrolled in steps; cards 5-16 are all the same one
rng = np.random.default_rng(1); kinds = [0, 1, 2, 3, 4] + [5] * 12 + [6, 7, 8]; art = np.repeat(rng.integers(0, 255, (9, 12, 112)), 10, 1)[:, :119].astype(np.int16)
page = np.concatenate([np.concatenate([art[k], np.zeros((1, 112), np.int16)])[:119 + i % 2] for i, k in enumerate(kinds)] + [np.full((200, 112), 9, np.int16)])
def view(y): return page[y // 2:y // 2 + g.WIN // 2]
assert g.shift(view(0), view(294)) == 294 and g.shift(view(300), view(260)) == -40
def scroll(stops, wrong={}):
    seen = []; moves = []; at = 0  # at = where the reader believes it is; wrong = steps misread by whole rows
    for i, y in enumerate(stops):
        if i: d = y - stops[i - 1] + round(wrong.get(i, 0) * g.PITCH); moves.append((d, view(stops[i - 1]), view(y))); at += d
        for r in range(20):
            if 0 <= r * g.PITCH - y <= g.WIN - 200: seen.append((round((r * g.PITCH - y + at) / g.PITCH), len(moves), 0, kinds[r], None))
    return {r: v[1] for r, v in sorted(g.rows_of(seen, moves).items())}
stops = [0, 480, 960, 1440, 1920, 2400, 2880, 3360, 3816]; right = dict(enumerate(kinds))
assert scroll(stops) == right
assert scroll(stops, {4: 1}) == right and scroll(stops, {4: 1, 5: 2}) == right and scroll(stops, {5: -1}) == right  # equal cards: misread steps are put right
gap = scroll([0, 480, 1960, 2400, 2880, 3360, 3816], {2: -2}); assert set(gap) < set(right) and all(right[k] == v for k, v in gap.items())  # jumped too far: rows are missing, never invented

win = np.zeros((g.WIN, 1080, 3), np.uint8)
for y in g.FIRST_ROWS: win[y - 30:y + 30, 740:1020] = (215, 70, 65)
assert g.near(g.buttons(win), g.FIRST_ROWS) and g.near(g.buttons(win[::4, ::4], 4), g.FIRST_ROWS) and not g.near(g.buttons(win), g.LAST_ROWS)

def screen(k=1.0, arrow=True):
    f = np.zeros((585, 270, 3), int); f[153, 150:200] = 40, 140, 20; f[153, 47:149] = 210, 50, 50
    if arrow: f[450:465, 188:200] = 200, 110, 20
    return (f * k).astype(int)
assert g.gift_screen(screen()) and not g.gift_screen(screen(arrow=False))
assert not g.gift_screen(screen(.25)) and not g.gift_screen(np.zeros((585, 270, 3), int))  # behind a dialog, other app
assert g.accept(1, .15, .5) and g.accept(0, .9, .15) and not g.accept(.71, .7, .3) and not g.accept(.3, .4, .02)

# ---------- cards
assert c.pos(0) == '1-1' and c.pos(59) == '2-30'
assert c.accept(.63, 0, True, False) and c.accept(.75, .06, False, True) and not c.accept(.75, .06, False, False) and not c.accept(.9, 0, False, False)
brown = np.full((136, 136, 3), (70, 35, 30), np.uint8); assert c.not_loaded(brown) and not c.not_loaded(rng.integers(0, 255, (136, 136, 3)).astype(np.uint8))
green = brown.copy(); green[96:122, 4:26] = 20, 150, 40; assert c.custom(green) and not c.custom(brown)
print('ok')
