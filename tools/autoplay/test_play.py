import play
assert play.parse('R1\n1. 集火中→2PSS1、3PSS1→答水題\n2. 答闇題\nR2\n1. 1PSS2→答水題') == [[('target', '中'), ('ss', 2, 1), ('ss', 3, 1), ('answer', '水'), ('answer', '闇')], [('ss', 1, 2), ('answer', '水')]]
b = lambda a, g='文科', n=0: dict(attr=a, genre=g, bonus=[0] * n)
assert play.pick([b('水/雷'), b('火'), b('水', n=1), b('水')], '水', '水') == 3      # plain, without bonus
assert play.pick([b('水', None), b('火'), b('水/雷'), b('光')], '水', '水') == 2      # not the LIVE button
assert play.pick([b('水'), b('火/水'), b('光/雷'), b('水')], '闇', '水') == 2          # charge only: no 水 in it
assert play.pick([b('火'), b('光'), b('雷'), b('闇')], '水', '水') == 0                # nothing fits: any
print('ok')
