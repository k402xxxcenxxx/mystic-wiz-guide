"""python tools/autoplay/test_enemy_attr.py — enemy attribute orbs on saved genre-select screens (read by eye in the runs)."""
import os
from battle_state import enemy_attrs
V = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'sim', 'runs', 'validate')
for f, want in [('tower2c/layout2_w1t1.png', ['雷', '雷']), ('tower2c/layout3_w2t1.png', ['雷/闇', '雷/水', '雷/光']),
                ('tower2c/layout1_w2t2.png', ['雷/水'])]:
    got = enemy_attrs(os.path.join(V, f), len(want))
    assert got == want, (f, got)
print('ok')
