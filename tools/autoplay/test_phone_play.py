"""python tools/autoplay/test_phone_play.py - reading and playing a battle on a phone, on saved pictures (no phone needed).
The pictures are from ReReChord3 HARD 5-1 (2026-12-27); values read by eye."""
import io, os, shutil, sys, tempfile, threading, time
sys.stdout.reconfigure(encoding='utf-8'); os.environ.pop('WIZ_PHONE', None)
import device
device.PHONE = 'test'  # the phone's places on the screen, without a phone
import battle_state, play, quiz, stage
from PIL import Image

V = os.path.join(stage.HERE, '..', '..', 'sim', 'runs', 'validate', 'rerechord3-5-1')
_sleep = time.sleep; time.sleep = lambda s: _sleep(min(s, 0.005))  # pictures need no time to settle
load = lambda n: Image.open(os.path.join(V, n + '.jpg')).convert('RGB')
stage.RUNS = tempfile.mkdtemp(); quiz.ASK = os.path.join(stage.RUNS, 'ask')

# ---- the battle screen: five small enemies in two rows, buttons, chain
im = load('five'); O = stage.orbs(im)
assert len(O) == 5 and [t for t in stage.attack_turns(im, O)] == [1] * 5 and all(stage.hp_ratio(im, o) > 0.94 for o in O) and stage.chain(im) == 1 and stage.ready(im)
assert [stage.body(o)[1] > o[1] for o in O] == [False, True, False, True, False]  # the back row hangs below its bar
assert [(b['attr'], b['genre']) for b in stage.genres([im], stage.RUNS, 'a')] == [('火', '英語'), ('火', '生活常識'), ('火', '動漫遊戲'), ('水', '國語')]
B = stage.genres([load('crystal')], stage.RUNS, 'b'); ALL = '火/水/雷/光/闇'
assert [(b['attr'], b['genre'], b.get('type')) for b in B] == [('雷/闇', '動漫遊戲', None), ('雷', '國語', None), (ALL, '國語', '大結晶'), ('火', '理科', None)]

class Fake:
    """A phone made of pictures: a tap opens the window that belongs to its place, another one closes it."""
    def __init__(s, allies):
        s.base = load('boss'); s.allies = [[load(n) for n in a] for a in allies]; s.field, s.menu, s.foe, s.log = [load('field')], [load('menu')], [load('boss_e1')], [load('log')]; s.w, s.page, s.fired = None, 0, []
        device.view = device.shot = lambda y0=0, y1=1600: s.base if s.w is None else s.w[s.page]
        device.tap, device.swipe = s.tap, lambda *a: None
    def tap(s, x, y, hold=0):
        if s.w is None:
            s.page = 0; s.w = s.field if (x, y) == stage.FIELD else s.menu if (x, y) == stage.MENU else s.allies[stage.SPIRIT_X.index(x)] if y == stage.SPIRIT_Y else s.foe; return
        dy = battle_state.panel_dy(s.w[s.page]); who = next((i for i, a in enumerate(s.allies) if a is s.w), None)
        if who is not None and abs(x - 176) < 6 and abs(y - 620 - dy) < 20: s.page = (s.page + 1) % len(s.w); return
        if who is not None and x == 450: s.fired.append(who + 1)
        elif who is not None: assert abs(x - 70) < 20 and abs(y - 305 - dy) < 40, ('a tap beside the close button', x, y)
        elif s.w is s.log: assert (x, y) == (450, 1366), ('only 關閉 may be tapped in the damage log', x, y)
        elif s.w is s.menu and (x, y) == (194, 1195): s.w = s.log; return
        elif s.w is s.menu: assert (x, y) == (705, 1195), ('only 返回 may be tapped in the menu', x, y)
        s.w = None

# ---- a whole state: both pages of effects, the red total HP, warnings
F = Fake([['p1', 'p1_2'], ['p2'], ['p2'], ['p2'], ['p5']]); s = stage.snap('t'); A = {a['pos']: a for a in s['allies'].values()}
assert (A[1]['hp'], A[1]['maxHp'], A[1]['atk'], A[1]['ready']) == (33687, 44312, 48002, False) and (A[5]['hp'], A[5]['maxHp'], A[5]['atk'], A[5]['ready']) == (27043, 37219, 61605, False)
assert A[2]['foesHp'] == 50195266 and A[2]['ready'] and {'能力提升', '詛咒', '恐怖'} <= {x['name'] for x in A[1]['states']}
e = s['enemies'][0]; assert (e['hpRatio'], e['turns'], e['attr'], [x['name'] for x in e['states']]) == (0.619, 1, '闇', ['預備中', '屬性結界', '蓄力'])
text = stage.brief(s); assert '再掉 11,531 就鎖 SS' in text and '敵人總 HP 50,195,266' in text and 'PASS 剩 3' in text, text
low = dict(s, allies={'x': dict(A[1], hp=22000)}); assert any('SS 已鎖' in a for a in stage.alerts(low))

D = (stage.open_panel(*stage.MENU), stage.damage_log())[1]; assert D['ok'] and stage.damage_text(D)[0] == '精靈1→敵3 AS傷害 闇 3下 15,485,444' and F.w is None, D

# ---- one watched turn: stop before anything that is not in the plan
stage.snap = lambda *a, **k: s  # read once above
hands = os.path.join(stage.RUNS, 'h.txt'); go = lambda text, **k: (open(hands, 'w', encoding='utf-8').write(text), play.play('t', hands, '火', watch=True, **k), quiz._read(os.path.join(stage.RUNS, 't', 'play.jsonl'))[-1])[1:]
R = 'R1\nR2\nR3\n'; asked = []; out, sys.stdout = sys.stdout, io.StringIO()
quiz.turn = lambda x, y, at, skip: asked.append((stage.GENRE.index((x, y)) + 1, skip)) or dict(q='題目', known=True, correct=True)
r, last = go(R + '1. 2PSS2→5PSS2→答火題'); assert r == 'stopped' and F.fired == [2] and last['stopped'] == '5SS2 現在不能放' and last['next'] == 1 and not asked, last  # skill 5 is grey: no answer
r, last = go(R + '1. 2PSS2→答火題'); assert r == 'ready' and F.fired == [2] and asked == [(4, 'ask')] and last['next'] == 2, (r, last, asked)  # goes on after skill 2, plain 火 button
r, last = go(R + '1. 2PSS2→答火題'); assert r == 'stopped' and '沒有下一步' in last['stopped'] and len(asked) == 1
r, last = go(R + '1. 2PSS2→答火題\n2. 答紫題'); assert r == 'stopped' and '沒有符合「紫」' in last['stopped'] and last['next'] == 2 and len(asked) == 1
r, last = go(R + '1. 2PSS2→答火題\n2. 答紫題', button=3, fast=True); assert r == 'ready' and asked[-1] == (3, True) and not os.path.exists(quiz.ASK + '.on')

# ---- a question put to the person watching
def watcher(what): return threading.Thread(target=lambda: (quiz.reply(limit=3), got.append(quiz.reply(what, limit=0.2))))
for what, may_pass, want in (('3', False, 2), ('p', True, 'p'), ('p', False, None), (None, True, None)):
    got = []; open(quiz.ASK + '.on', 'w').close(); w = watcher(what); w.start(); t = time.perf_counter(); r = quiz.ask('問題', list('甲乙丙丁'), t + 0.8, may_pass=may_pass); w.join()
    assert r == want and not os.path.exists(quiz.ASK + '.json'), (what, may_pass, r)
os.remove(quiz.ASK + '.on'); assert quiz.reply() == 'END' and quiz.reply('2').startswith('too late')
shutil.rmtree(stage.RUNS); sys.stdout = out; print('ok')
