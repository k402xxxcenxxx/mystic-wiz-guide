"""python test_box.py - offline checks of box.py (no emulator, no icon index needed)"""
import numpy as np
from PIL import Image
import box

def page(costs):
    a = np.zeros((1600, 900, 3), np.uint8)
    for n, v in enumerate(costs):
        x, y = round(box.X0 + n % 5 * box.PITCH) - 3, round(box.Y0 + n // 5 * box.PITCH) + 122
        for k, ch in enumerate(str(v)): a[y:y + 20, x + 4 + 17 * k:x + 22 + 17 * k][box.DIGITS[int(ch)]] = 255
    return Image.fromarray(a)

costs = [3, 8, 10, 33, 38, 83, 88, 60, 69, 96, 47, 71, 25]
im = page(costs); assert [box.cost_of(im, n) for n in range(len(costs))] == costs
assert sum(box.filled(t) for t in box.tiles(im)) == len(costs)

rng = np.random.default_rng(1); lst = rng.integers(0, 255, (3000, 900, 3), np.uint8)
def view(y): return Image.fromarray(np.concatenate([np.zeros((box.TOP, 900, 3), np.uint8), lst[y:y + 1600 - box.TOP]]))
assert box.shift(view(0), view(585)) == 585 and box.shift(view(900), view(900)) == 0
try: box.shift(view(0), view(1200)); raise AssertionError('a jump past the overlap must stop')
except box.Stop: pass
assert box.sure(.9, .01, False) and not box.sure(.79, .01, False) and box.sure(.6, .1, True)
print('ok')
