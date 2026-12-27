"""python tools/autoplay/test_stage.py — the battle-state reader on saved screens (values read by eye), no emulator needed."""
import os
import numpy as np
from PIL import Image
import stage
HERE = os.path.dirname(os.path.abspath(__file__)); V = os.path.join(HERE, '..', '..', 'sim', 'runs', 'validate', 'story')

for f, want in {'3-1/w1t1': (0, [2, 4, 1]), '3-1/w1t2': (1, [1, 3, 1]), '3-1/w2t1': (3, [3]), '3-1/w3t1': (4, [1, 2, 2]), '3-1/w4t1': (6, [2, 2, 1]),
                '3-1/w4t3': (8, [1, 1]), '3-1/w5t1': (10, [2]), '3-1/w5t3': (12, [3]), '2-1/w2t1': (1, [2, 2, 2]), '2-1/w5t1': (5, [1])}.items():
    im = Image.open(os.path.join(V, f + '.png')).convert('RGB'); got = stage.chain(im), stage.attack_turns(im, stage.orbs(im))
    assert got == want, (f, got, want)

# damage log: who hit whom, attribute, value; the hits add up to the game's own total
assert [stage.ready(Image.open(os.path.join(V, '..', 'couyes-2-1', f + '.jpg'))) for f in ('logos', 'attack', 'result')] == [True, False, False]  # big event logos; glowing attack; result screen
R = stage.log_rows(Image.open(os.path.join(HERE, 'test-log.png')).convert('RGB')); hits = [(r[2]['by'], r[2]['to'], r[2]['attr'], r[2]['value'], r[2]['type']) for r in R if r[0] == 'hit']
assert [r[2:] for r in R if r[0] == 'turn'] == [(1, 2)], R
assert hits == [(b, t, '水', v, 'AS傷害') for b, t, v in [(1, 2, 1762), (2, 2, 2080), (3, 3, 5271), (1, 3, 1996), (2, 1, 2283), (1, 1, 1918)]], hits
assert [r[3] for r in R if r[0] == 'sum'] == [sum(h[3] for h in hits)] == [15310]

# before / after: of two enemies with one name the right one is reported as fallen
E = lambda pos, hp, turns, *st: dict(pos=pos, name='火焰傑姆', hpRatio=hp, turns=turns, states=[dict(name=n, turns=t, value=None, text=f'剩餘{t}回合') for n, t in st])
S = lambda chain, *en: dict(chain=chain, modes=[], field=[], buttons=[], enemies=list(en), allies={})
assert stage.changes(S(1, E(1, 0.4, 3), E(2, 1.0, 2, ('鐵壁防禦', 9))), S(2, E(1, 0.9, 1, ('鐵壁防禦', 8)))) == [
    '連鎖 1 → 2', '敵1 火焰傑姆 倒下', '敵2 火焰傑姆 HP% 100.0 → 90.0', '敵2 火焰傑姆 攻擊回合 2 → 1', '敵2 火焰傑姆 鐵壁防禦 剩餘回合 9 → 8']
assert stage.changes(S(0, E(1, 1.0, 1)), S(0, E(1, 0.6, 1), E(2, 0.6, 1)))[-1] == '敵2 火焰傑姆 出現'  # 分裂
assert stage.field_rows(['沒有賦予任何效果']) == []
assert [(f['name'], f['value'], f['turns']) for f in stage.field_rows(['防護領域', '效果值:1000', '尚有10回合', '重擊領域', '尚有3回合'])] == [('防護領域', '1000', 10), ('重擊領域', None, 3)]

# scrolling a list of hits that all look alike: the shift nearest to the swipe, and 0 at the end of the list
rows = np.tile(np.random.default_rng(1).integers(0, 255, (121, 40)), (20, 1)); assert stage.scrolled(rows[:1090], rows[615:1705]) == 615 and stage.scrolled(rows[:1090], rows[:1090]) == 0
# quick states have no battle number: that is not a change
q = dict(chain=0, modes=[], field=[], buttons=[], enemies=[]); assert stage.changes(dict(q, quest={'battle': '1/1'}), q) == [] and stage.changes(dict(q, quest={'battle': '1/2'}), dict(q, quest={'battle': '2/2'})) == ['戰鬥 1/2 → 2/2']
# ReReChord3 on the emulator: a bright victory over the answer screen is not a turn; a button drawn 7 points aside is not ALL; the explaining box (with a picture below it) is found, the damage log is not such a box
load = lambda n: Image.open(os.path.join(stage.HERE, '..', '..', 'sim', 'runs', 'validate', 'rerechord3-5-1', n + '.jpg')).convert('RGB'); im = load('buttons_emulator')
assert not stage.ready(load('victory_emulator')) and stage.ready(im) and [stage.button_attr([im], *g) for g in stage.GENRE] == ['水', '雷', '雷', '火/水/雷/光/闇']
assert stage.talk(load('talk_emulator')) == 223 and stage.talk(im) is None and stage.talk(load('log')) is None
assert [stage.seconds(x) for x in ('0.72秒', '072秒', '24秒', '6次')] == ['0.72秒', '0.72秒', '?.24秒', '6次']
print('ok')
