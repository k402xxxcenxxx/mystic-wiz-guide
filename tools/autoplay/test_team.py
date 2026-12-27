"""python tools/autoplay/test_team.py - the team tool on saved pictures (no device). `phone` as argument: the phone's places (run by the test itself)."""
import os, random, subprocess, sys
sys.stdout.reconfigure(encoding='utf-8'); os.environ.pop('WIZ_PHONE', None)
import device
PHONE = sys.argv[1:] == ['phone']; device.PHONE = 'test' if PHONE else None
import team
from PIL import Image

V = os.path.join(team.ROOT, 'sim', 'runs', 'validate', 'rerechord3-5-1')
def load(n, y): im = Image.new('RGB', (900, 1600)); im.paste(Image.open(os.path.join(V, n + '.jpg')).convert('RGB'), (0, y)); return im
def stops(f, *a):
    try: f(*a)
    except SystemExit as e: return str(e)
    raise AssertionError('did not stop')
icons = os.path.exists(team.icons.INDEX) and os.path.exists(team.icons.CARDS)  # built by icons.py, not in the repo

if PHONE:
    a, b = (load(n, 1090) for n in ('stage_before', 'stage_after')); top = load('editor_top', 20)
    assert team.stats(top) == ['12164/13786', '8221/16981', '11941/14241', '11100/13850', '10080/17700'] and team.number_at(top, team.TITLE) == 16
    if icons:
        want = team.team('丈八蛇矛,803057,峨嵋刺,802986,803062', {}); s, t = team.stage_page(a), team.stage_page(b); bad = lambda s, *ex: [x for ok, x in team.problems(s, want, ex) if not ok]
        assert (s['ex'], s['auto'], s['helper'], s['number'], s['magic']) == ([False, True, False, True, True], True, False, 16, '0'), s
        assert not bad(t) and len(bad(s)) == 5 and '自動 ON' in bad(s)[3] and bad(t, 2) == ['2 中二病小魔王 飛刀：要切成 EX-AS'], (bad(s), bad(t, 2))
        want[0], want[1] = want[1], want[0]; assert bad(t)[0] == '1 應為 中二病小魔王 飛刀，現在是 豪烈莽姬 丈八蛇矛' and len(bad(t)) == 2
    print('ok'); sys.exit()

# the drags: a card that is dropped on another place pushes the others along
for _ in range(200):
    cur = random.sample(range(5), 5); x = list(cur)
    for a, b in team.moves(cur, range(5)): x.insert(b, x.pop(a))
    assert x == list(range(5)), (cur, x)
W = [{'1'}, {'2'}, {'3', '33'}, {'4'}, {'5'}]
assert team.vacancies([['2'], ['9'], ['33'], [], ['1']], W) == ([1, None, 2, None, 0], [3, 4]) and team.vacancies([['1'], ['1'], ['2'], ['3'], ['4']], W) == ([0, None, 1, 2, 3], [4])

im = load('editor_emulator', 0)
assert team.page_no(im) == (1, 9) and team.stats(im) == ['7095/9001', '9615/6237', '10215/6071', '7187/10321', '9565/6301'] and team.number_at(im, team.TITLE) == 4 and team.used(im) == [True, True] + [False] * 13
if icons:
    T = team.tiles(im, team.GRID, 15); assert [team.say(t) for t in T[2:6]] == ['自我探索的魔導王 賽羅浦斯特‧Ⅴ', '餓獸少女 奈薇‧碧昂卡', 'MARELESS 夢境的新年', '蘊藏光芒的聖犬 庫西'] and not team.stage_page(im)
    assert '不只一張' in stops(team.team, '飛刀,1,2,3,4', {}) and '找不到' in stops(team.team, '沒有這張卡,1,2,3,4', {}) and '要 5 張' in stops(team.team, '803057', {})
    assert team.team('飛刀@51-6,49,17,803061,803062', {'803057': [], '49': [], '17': []})[0] == ({'803057'}, (51, 6))

    # the whole of `set`, on a pretended editor of two pages: the wanted copy is brought in, the order is right, nothing is saved unless asked for
    class Editor:
        def __init__(s): s.team = ['b', 'a', 'x', 'd', 'e']; s.page = 1; s.grid = {1: ['x', 'q'], 2: ['z', 'c']}; s.saved = None
        def drag(s, x0, y0, x1, y1):
            to = round((x1 - team.SLOT[0]) / team.SLOT[2]); a = round((x0 - team.SLOT[0]) / team.SLOT[2])
            if y0 == team.SLOT[1]: s.team.insert(to, s.team.pop(a))
            else: s.team[to] = s.grid[s.page][round((x0 - team.GRID[0] - team.GRID[3] / 2) / team.GRID[2])]
    E = Editor(); ids = {'a': '1', 'b': '2', 'c': '3', 'd': '4', 'e': '5', 'x': '6', 'q': '7', 'z': '8'}; want = [({ids[k]}, None) for k in 'abcde']; import numpy as np
    device.tap = lambda x, y: (x, y) == team.DECIDE and setattr(E, 'saved', list(E.team)); device.drag = E.drag; device.shot = lambda: im; team.time.sleep = lambda s: None
    team.open_editor = lambda n: None; team.stage_page = lambda im: dict(cards=[([ids[k]], 0.9) for k in E.team], ex=[False] * 5, number=4, auto=False, helper=True, magic='0'); team.still = lambda: im
    team.page_no = lambda im: (E.page, 2); team.goto = lambda n: setattr(E, 'page', n) or im; team.tiles = lambda im, box, n: [([ids[k]], 0.9) for k in E.grid[E.page]]; team.used = lambda im: [k in E.team for k in E.grid[E.page]]
    pics = {k: np.random.default_rng(i).random((25, 25)) for i, k in enumerate(ids)}; team.art = lambda im, i: pics[E.team[i]]; team.stats = lambda im: ['1/1'] * 5
    out, sys.stdout = sys.stdout, open(os.devnull, 'w', encoding='utf-8')
    said = stops(team.set_team, want, 16, True, {}); assert '不是 16' in said and E.team == list('baxde')
    assert team.set_team(want, 4, False, {}) is None and E.team == list('abcde') and E.saved is None
    E.__init__(); E.grid[2] = ['z', 'q']; assert '找不到' in stops(team.set_team, want, 4, True, {}) and E.saved is None
    sys.stdout = out
subprocess.run([sys.executable, __file__, 'phone'], check=True, stdout=subprocess.DEVNULL); print('ok' if icons else 'ok (without the card icons)')
