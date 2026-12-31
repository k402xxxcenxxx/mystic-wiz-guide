import numpy as np, play, stage
from PIL import Image
assert play.parse('R1\n1. 集火中→2PSS1、3PSS1→答水題\n2. 答闇題\nR2\n1. 1PSS2→答水題') == [[('target', '中'), ('ss', 2, 1), ('ss', 3, 1), ('answer', '水'), ('answer', '闇')], [('ss', 1, 2), ('answer', '水')]]
assert play.parse('R1\n1. 4PSS2→答水題集火中') == [[('target', '中'), ('ss', 4, 2), ('answer', '水')]]  # was dropped without a word: the skill hit the wrong enemy
b = lambda a, g='文科', n=0: dict(attr=a, genre=g, bonus=[0] * n)
assert play.pick([b('水/雷'), b('火'), b('水', n=1), b('水')], '水', '水') == 3      # plain, without bonus
assert play.pick([b('水', None), b('火'), b('水/雷'), b('光')], '水', '水') == 2      # not the LIVE button
assert play.pick([b('水'), b('火/水'), b('光/雷'), b('水')], '闇', '水') == 2          # charge only: no 水 in it
assert play.pick([b('火'), b('光'), b('雷'), b('闇')], '水', '水') == 0                # nothing fits: any
live = b('光/水', None, 2)
assert play.pick([live, live, b('火'), b('闇', None)], '闇', '火') == 3 and play.fits(b('闇', None), '闇', '火')   # lost 困難正夢級 twice: the genre name was not read, so it answered 火
assert not play.fits(live, '闇', '火') and not play.fits(live, '水', '水') and not play.fits(b('光'), '火', '火')   # -> PASS
assert [play.how(*a) for a in ((False, True, 1), (False, True, 0), (False, False, 0), (True, True, 2), (True, True, 0))] == ['always', 'wrong', False, True, False]
# colours of a genre button: one, two (they blend to a third one on the band), ALL (rainbow band, one-coloured orb)
def button(band, left, right):
    a = np.zeros((300, 300, 3), np.uint8); x, y = 200, 150; a[y - 40:y + 40, x - 172:x - 121] = left; a[y - 40:y + 40, x - 121:x - 70] = right
    for k, (dx, dy) in enumerate(stage._BAND): a[int(y + dy), int(x + dx)] = band[k % len(stage._BAND_DEG) * len(band) // len(stage._BAND_DEG)]
    return stage.button_attr([Image.fromarray(a)], x, y)
B, Y, R, G, P = (20, 110, 240), (250, 220, 20), (230, 40, 20), (90, 220, 90), (150, 30, 200)
assert button([B], B, B) == '水' and set(button([B, G, Y], B, Y).split('/')) == {'水', '雷'} and set(button([B, P, R], B, R).split('/')) == {'水', '火'}
assert button([B, G, Y], P, P) == button([R, Y], G, G) == '火/水/雷/光/闇'
# MENU button of a story (top) against the orange sky behind a result window (bottom): both measured on the emulator
tiles = Image.open('story-menu.png')
def screen(y): im = Image.new('RGB', (900, 1600)); im.paste(tiles.crop((0, y, 220, y + 70)), (680, 60)); return im
assert play.story(screen(0)) and not play.story(screen(70))
print('ok')
