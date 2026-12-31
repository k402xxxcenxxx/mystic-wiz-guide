"""Collects free crystals by reading story events on the emulator: no team, no magic, nothing to lose, never spends a crystal.

  python crystals.py run ACCOUNT [--goal 500] [--hours 8] [--survey]   unlock past events one by one (1 gold each) and read the stories that pay
  python crystals.py collect                                          take the crystals out of the gift box and print the total
  python crystals.py status ACCOUNT                                   what this account has done so far

The game must be past its tutorial, logged in, with 遊戲設定 > 機能設定 > 略過故事 ON. Stopping (Ctrl+C) and starting again goes on where it was.
data/crystals-ACCOUNT.json: events this account has finished. crystal-events.json: what every event pays, learned on any account:
events known to pay nothing are left out, unless --survey asks to visit every event not in that list yet."""
import argparse, atexit, ctypes, json, os, re, socket, subprocess, sys, time
import numpy as np
from PIL import Image
import device as d, play

PLAYER = r'C:\Program Files\BlueStacks_nxt\HD-Player.exe'
PORT = int(d.SERIAL.split('-')[1]) + 1  # adb port of the emulator, 5555 for the first one
INSTANCE = 'Pie64' if PORT == 5555 else f'Pie64_{(PORT - 5555) // 10}'  # shortcut: BlueStacks' usual numbering, read bluestacks.conf when an instance has another name
HERE = os.path.dirname(os.path.abspath(__file__))
KNOWN = os.path.join(HERE, 'crystal-events.json')
pic = lambda n: Image.open(os.path.join(HERE, 'crystals', n + '.png'))

class Stop(Exception): pass    # this event failed: start the game again and go on with the next one
class Guard(Exception): pass   # a window about spending crystals: nobody presses anything

FAILS = (Stop, Guard, MemoryError, OSError, RuntimeError, SystemExit)  # the last ones: no memory, connection to the emulator or OCR broken

def say(*a): print(time.strftime('%T'), *a, flush=True)

# ---- the picture -------------------------------------------------------------------------------------------
# d.shot() makes BlueStacks lose ~7 MB of the PC's memory every time: 44 GB after a night, and then everything on the PC fails (2026-12-30).
# So for hours of work its window is made as large as the game's own picture and read from the PC side, which costs nothing.
def big_window():
    from ctypes import wintypes as W
    u = ctypes.windll.user32; h = d._window(); top = u.GetAncestor(h, 2) if h else 0; c, o = W.RECT(), W.RECT()
    if not h: say('BlueStacks window not found: pictures come from Android, which slowly eats memory'); return
    if u.IsIconic(top): u.ShowWindow(top, 4); u.SetWindowPos(top, 1, 0, 0, 0, 0, 0x13); time.sleep(1)  # minimised: open again behind the other windows
    u.GetClientRect(h, ctypes.byref(c)); u.GetWindowRect(top, ctypes.byref(o)); w, t = o.right - o.left, o.bottom - o.top
    if (c.right, c.bottom) == d.SIZE: return
    size = lambda a, b: u.SetWindowPos(top, 0, o.left, o.top, a, b, 0x414)  # 0x400: BlueStacks is not asked, else it can refuse to be larger than the PC's screen
    size(w - c.right + d.SIZE[0], t - c.bottom + d.SIZE[1]); atexit.register(size, w, t); time.sleep(3)

def screen():
    good = lambda im: im is not None and im.size == d.SIZE
    im = d.frame(False)
    if not good(im) and time.time() - screen.last > 60: screen.last = time.time(); big_window(); im = d.frame(False)  # someone minimised it or changed its size
    return im if good(im) else d.shot()
screen.last = 0

def emulator(seconds=240):
    """start BlueStacks when it is not there: the graphics driver can close it in the middle of a run (2026-12-30)"""
    if d._window(): return
    say('BlueStacks is gone: starting it'); subprocess.Popen([PLAYER, '--instance', INSTANCE], creationflags=8, close_fds=True); end = time.time() + seconds
    while time.time() < end:
        time.sleep(5)
        try:  # adb does not always find it by itself
            with socket.create_connection(('127.0.0.1', 5037), 3) as c: c.sendall(b'0012host:emulator:%d' % PORT)
        except OSError: d.adb('start-server')
        if d._window() and d.adb('shell', 'getprop sys.boot_completed').strip() == b'1': time.sleep(15); big_window(); return
    raise Stop('BlueStacks does not start')

def memory_left():
    """GB Windows can still give to programs"""
    class M(ctypes.Structure): _fields_ = [('size', ctypes.c_ulong), ('load', ctypes.c_ulong)] + [(n, ctypes.c_ulonglong) for n in 'phys_all phys all left virt_all virt ext'.split()]
    m = M(); m.size = ctypes.sizeof(m); ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)); return m.left / 2 ** 30

# ---- looking ---------------------------------------------------------------------------------------------
def rgb(im): return np.asarray(im.convert('RGB')).astype(int)

def corr(a, t):
    """correlation of two pictures of one size"""
    a, t = a - a.mean(), t - t.mean(); return (a * t).sum() / (np.sqrt((a * a).sum() * (t * t).sum()) + 1e-6)

def slide(a, t):
    """correlation of the picture t with a at every place. By Fourier transform: all windows at once took 500 MB"""
    a, t = (x[..., None] if x.ndim == 2 else x for x in (a.astype(float), t.astype(float))); t = t - t.mean(); a = a - a.mean(); (H, W, _), (h, w, _) = a.shape, t.shape
    fit = lambda k: sum(np.fft.irfft2(np.fft.rfft2(k[0][..., c]) * np.conj(np.fft.rfft2(k[1][..., c], (H, W))), (H, W)) for c in range(a.shape[2]))[:H - h + 1, :W - w + 1]
    one = np.ones_like(t); mean, square = fit((a, one)), fit((a * a, one)); var = np.maximum(square - mean ** 2 / t.size, 1e-3)
    return fit((a, t)) / np.sqrt(var * (t * t).sum() + 1e-6)

gray = lambda im, size: np.asarray(im.convert('L').resize(size)).astype(float)
def trio(im, x0=70, y0=335): return np.concatenate([gray(im.crop((x - x0 - 26, y - y0 - 26, x - x0 + 26, y - y0 + 26)), (13, 13)) for x, y in ((125, 387), (245, 387), (365, 387))])
HOME, NAV = trio(pic('home')), np.asarray(pic('nav').convert('L')).astype(float)
FILTER = np.asarray(pic('filter').convert('L')).astype(float)
COMPLETE, LEFT = gray(pic('complete'), pic('complete').size), (np.asarray(pic('left').convert('RGB')).min(2) > 190).astype(float)

def ocr(im): return [(l['text'].replace(' ', ''), l['x'] + l['w'] / 2, l['y'] + l['h'] / 2) for l in d.ocr([im])[0]]
def words(L): return ''.join(x[0] for x in L)
def text(im, box, scale=2):
    c = im.crop(box); return words(ocr(c.resize((c.width * scale, c.height * scale))))
def title(im): return text(im, (100, 240, 800, 350))
def bright(im): return rgb(im.crop((20, 1460, 140, 1580))).mean() > 60
def home(im): return corr(trio(im, 0, 0), HOME) > .93  # 活動+: its three round icons, without the background: that can be black
def menu(im): return bright(im) and corr(gray(im.crop((10, 1455, 890, 1595)), (88, 14)), NAV) > .7  # the bottom menu, not dimmed

def ok_button(im):
    """y of the red button in the middle of a window. The first red block of a button's height, not the biggest (red carpets)"""
    a = rgb(im)[600:1450, 370:530]; r = np.flatnonzero(((a[..., 0] > 170) & (a[..., 1] < 125) & (a[..., 2] < 110)).mean(1) > .55)
    for g in np.split(r, np.flatnonzero(np.diff(r) > 6) + 1):
        if 35 < len(g) < 100: return 600 + int(g[0] + g[-1]) // 2

def loading(im): return gray(im, (45, 80)).mean() < 25 and not ok_button(im)  # black. The window 已略過故事 is almost as dark but has its button

def network(im):
    """the window 通訊錯誤: red 是 and blue 否 at one height"""
    a = rgb(im); l, r = a[950:985, 230:260].reshape(-1, 3).mean(0), a[950:985, 527:557].reshape(-1, 3).mean(0)
    return l[0] > 150 and l[1] < 90 and r[2] > 140 and r[0] < 60 and bool(re.search('通訊|網路', text(im, (40, 560, 860, 860))))

def guard(s):
    if re.search('接續|接關|儲值|水晶.{0,12}(使用|消耗|購買|復活)|(使用|消耗|購買|復活).{0,12}水晶', s): raise Guard(s[:150])

def look():
    for _ in range(7):
        im = screen()
        if not network(im): return im
        say('network window: again'); d.tap(300, 967); time.sleep(4)
    raise Stop('no network')  # pressing 是 does not help when the connection itself is broken: a new login does

def tap(x, y, wait=1.2): d.tap(int(x), int(y)); time.sleep(wait)
def until(f, seconds):
    """f(picture) as soon as it is true; None after so many seconds"""
    end = time.time() + seconds
    while True:
        r = f(look())
        if r or time.time() > end: return r or None
        time.sleep(.05)

def still(seconds=1.6):
    """wait until the middle of the page stops moving"""
    last = []
    def f(im):
        last.append(gray(im.crop((100, 560, 800, 1240)), (70, 68))); return len(last) > 1 and np.abs(last[-1] - last[-2]).mean() < .6
    until(f, seconds)
def scroll(px=400): d.swipe(450, 1150, 450, 1150 - px, 700); still()

def wait(f, seconds, what):
    end = time.time() + seconds; L = []
    while time.time() < end:
        im = look(); L = ocr(im); r = f(im, L)
        if r: return im, L, r
        time.sleep(.3)
    raise Stop(f'no {what}: {words(L)[:150]}')

# ---- getting around --------------------------------------------------------------------------------------
def settle(seconds=90):
    """from a story, window or diary to a page with the bottom menu"""
    end = time.time() + seconds; calm = 0; s = ''; quiet = time.time()  # quiet: since when a page we do not know stands there
    while time.time() < end:
        im = look()
        if loading(im): calm = 0; quiet = time.time(); time.sleep(.1); continue  # black: loading
        if play.story(im): play.skip_story(); calm = 0; quiet = time.time(); continue
        if menu(im):
            calm += 1
            if calm > 1: return
            time.sleep(.15); continue
        calm = 0; L = ocr(im); s = words(L); guard(s)
        if '答題成績' in s: raise Stop('a battle is running: finish it by hand')
        if '日記' in title(im): tap(145, 190, 2.5); continue
        if re.search('選擇顯示|顯示方式', s): tap(580, 1146, 2); continue  # the filter of the gift box: its red button in the middle is not a way out
        if re.search('章移動|過關隊伍', s): tap(80, 112, 2.5); continue  # some events open at a battle stage: its back arrow
        close = [x for x in L if x[0] == '關閉' and x[2] > 1100]
        y = ok_button(im) if len(s) > 3 and '選單' not in s else None
        if close: tap(*close[0][1:], 2)
        elif y: tap(450, y, 1.5)
        elif '連線中' in s: quiet = time.time(); time.sleep(.1)
        elif time.time() - quiet > 1.5: tap(8, 330, .3); quiet = time.time()
        else: time.sleep(.1)
    raise Stop('cannot get back to a menu: ' + s[:120])

def login(seconds=170):
    """start the game again. Answers 否 to 高級用戶, closes the news; presses START only when the title page shows an ID (else it would open a new account)"""
    emulator()
    d.adb('shell', 'am', 'force-stop', 'tw.sonet.wiz'); time.sleep(2)
    d.adb('shell', 'monkey', '-p', 'tw.sonet.wiz', '-c', 'android.intent.category.LAUNCHER', '1'); time.sleep(12)
    end = time.time() + seconds; calm = 0; s = ''
    while time.time() < end:
        im = screen()
        if menu(im):
            calm += 1
            if calm > 1: return
            time.sleep(1); continue
        calm = 0
        if network(im): tap(300, 967, 4); continue
        L = ocr(im); s = words(L); close = [x for x in L if x[0] == '關閉']
        if '高級用戶' in s: tap(600, 1180, 3)
        elif 'START' in s and re.search('[A-Z0-9]{7,8}', text(im, (30, 1500, 340, 1590), 3).split('ID')[-1]): tap(450, 1347, 6)
        elif close and re.search('公告|資訊', s): tap(*close[0][1:], 2)
        else: time.sleep(1.5)
    raise Stop('login failed: ' + s[:120])

def go_home():
    for _ in range(6):
        settle()
        if home(look()): return
        tap(228, 1520, 1)
    raise Stop('cannot reach 活動+')

def books():
    """-> 活動一覽, its top"""
    go_home()
    for _ in range(4):
        tap(125, 387, .8)
        if until(lambda im: not home(im), 3): break  # the first taps after a loading page are ignored now and then
    _, _, r = wait(lambda im, L: '活動一覽' in title(im) and 'list' or re.search('omplete率|精靈數', words(L)) and 'cover', 15, '過去活動')
    if r == 'cover': tap(450, 900, .5); wait(lambda im, L: '活動一覽' in title(im), 15, '活動一覽')
    filled(icons); top()

def filled(f, seconds=25):
    """the frame of a list comes first, its content seconds later: an empty list is never taken as seen"""
    end = time.time() + seconds
    while time.time() < end:
        r = f(look())
        if r: still(1); return
        time.sleep(.1)
    raise Stop('list stays empty')

def top():
    last = None
    for _ in range(12):
        a = gray(look().crop((100, 380, 800, 1100)), (70, 72))
        if last is not None and np.abs(a - last).mean() < 2: return
        last = a; d.swipe(450, 500, 450, 1150, 200); time.sleep(.7)

# ---- the lists of past events ------------------------------------------------------------------------------
def norm(v): v = v - v.mean(); return v / (np.sqrt((v * v).sum()) + 1e-6)
def like(h, seen, least): return next((s for s in seen if np.max(h @ np.asarray(s['h'] if isinstance(s, dict) else s)) > least), None)  # h: one fingerprint or several

def icons(im):
    """活動一覽: [(x, y of the picture, fingerprint)], found by the dark label a/b under each"""
    a = rgb(im); out = []
    for x in (200, 450, 700):
        dark = (a[360:1160, x - 48:x + 48].max(2) < 90).mean(1) > .45; edge = a[360:1160, x - 75:x - 62].min((1, 2)) > 120; f = np.flatnonzero(dark & edge)
        for g in np.split(f, np.flatnonzero(np.diff(f) > 3) + 1):
            y = 360 + int(g.mean()) if len(g) else 0
            if 20 < len(g) < 42 and y > 560: out.append((x, y - 120, norm(gray(im.crop((x - 85, y - 195, x + 85, y - 45)).convert('L'), (20, 18)).ravel())))
    return sorted(out, key=lambda q: (round(q[1] / 60), q[0]))

def rows(im):
    """系列一覽: [(y of the count, fingerprints: as it is, and some pixels higher and lower)] of every whole row, found by the parchment between them"""
    a = rgb(im)[350:1345, 250:650]; paper = ((a[..., 0] > 195) & (a[..., 1] > 180) & (a[..., 2] > 140) & (a[..., 0] - a[..., 2] < 75) & (a[..., 0] >= a[..., 2] + 8)).mean(1)
    f = np.flatnonzero(paper < .93); ys = [390 + int(g[0] + g[-1]) // 2 for g in np.split(f, np.flatnonzero(np.diff(f) > 3) + 1) if 120 < len(g) < 146]
    return [(y, np.array([thumb(im, y + k) for k in (0, -4, -3, -2, -1, 1, 2, 3, 4)])) for y in ys]

def thumb(im, y): return norm(gray(im.crop((230, int(y) - 105, 600, int(y) - 22)), (37, 8)).ravel())

def complete(im, y):
    """does the row carry the word Complete! left of its frame (dark outlines on the parchment)? Nothing left to gain there"""
    return (rgb(im)[max(0, int(y) - 113):int(y) - 85, 72:112].max(2) < 110).mean() > .1

def pick(todo):
    """in the open 系列一覽: tap the first event with todo(fingerprints), looking downwards -> its fingerprints or None"""
    before = None
    for _ in range(20):
        im = look()
        for ry, rh in rows(im):
            if not complete(im, ry) and todo(rh): tap(450, ry - 45, .8); return rh
        a = gray(im.crop((100, 360, 800, 1340)), (70, 98))
        if before is not None and np.abs(a - before).mean() < 3: return None
        before = a; scroll(450)

def walk(todo):
    """-> the next event with todo(fingerprint), opened; None when every list has been seen. Finished lists are remembered in walk.seen"""
    books(); same = 0; last = None; checked = False
    for _ in range(140):
        im = look(); fresh = [q for q in icons(im) if like(q[2], walk.seen, .85) is None]
        for x, y, h in fresh[:1]:
            tap(x, y, .5); im, L, _ = wait(lambda i, l: '系列' in title(i), 12, '系列一覽'); filled(rows); r = pick(todo)
            if r is not None: return r
            walk.seen.append(h); walk.save(); tap(145, 190, .6); wait(lambda i, l: '活動一覽' in title(i), 10, '活動一覽'); filled(icons)
        if fresh: last = None; continue
        a = gray(im.crop((100, 380, 800, 1160)), (70, 78))
        if last is not None and np.abs(a - last).mean() < 3:
            same += 1
            if same > 1:
                if checked: return None
                checked = True; same = 0; last = None; books(); continue  # a scroll can be ignored: "the end" counts only when a second look finds nothing either
        else: same = 0
        last = a; scroll(470)
    return None
walk.seen, walk.save = [], lambda: None

def unlock(stay=False):
    """活動資訊 -> its group on 活動+. Pays 1 gold, never anything else -> name
    stay: unlock it only, back to 系列一覽 -> None when it was open already and the game went to 活動+ by itself"""
    im, L, p = wait(lambda i, l: [x for x in l if '遊玩' in x[0]], 10, '遊玩活動'); time.sleep(.5); tap(*p[0][1:], .7); last = [time.time()]
    def opened(i, l):
        s = words(l)
        if re.search('要解放|要前往', s) or home(i) and (banners(i) or '常駐活動' in s): return s  # 常駐: museums and dungeons, only battles there
        if any('遊玩' in x[0] for x in l) and time.time() - last[0] > 3.5: tap(*p[0][1:], .5); last[0] = time.time()  # the page ignores a tap while it slides in
    im, L, s = wait(opened, 25, '解放')
    name = ''
    if '要前往' in s or '要解放' in s:
        name = re.sub(r'(活動)?(解放期間|已經解放).*|^.*?返回', '', ''.join(x[0] for x in L if 540 < x[2] < 800))[:40]
        if '所需' in s:
            if not re.search('1金幣', s): raise Stop('price? ' + s[:150])
            yes = [x for x in L if x[0] == '是']; tap(300, yes[0][2] if yes else 957, 1); im, L, _ = wait(lambda i, l: '要前往' in words(l), 10, '要前往')
        yes = [x for x in L if x[0] in ('是', '昰')]; q = [x for x in L if '前往' in x[0]]; y = yes[0][2] if yes else q[0][2] + 115
        if stay:
            tap(600, y, .8)
            for _ in range(8):
                if until(lambda i: '系列' in title(i), 2.5 if _ else .1): filled(rows); return name
                if '要前往' not in words(ocr(look())): tap(145, 190, .5)  # not while the window is closing: ignored then. Only 前往 is not enough: it can be in the story's text
            raise Stop('no way back to 系列一覽')
        tap(300, y, 3)
    if stay: name = None
    wait(lambda i, l: home(i) and (banners(i) or '常駐活動' in words(l)), 15, 'banners'); return name

def series(todo):
    """unlock every event of the next series with something to do, then open its group: the way there and the slow change to 活動+ once for all of them
    -> ([fingerprints], names); None when every list has been seen"""
    series.now = None; h = walk(todo); H = series.opened = []; names = []
    if h is None: return None
    while h is not None:
        H.append(h); series.now = [h]; name = unlock(True); names.append(name)
        if name is None: return H, names  # had been open: its group is on the screen, the rest of the series comes next time
        h = pick(lambda q: todo(q) and like(q, [x[0] for x in H], .93) is None)
    top()
    if pick(lambda q: like(q, [H[-1][0]], .93) is not None) is None: raise Stop('event not found again')
    unlock(); return H, names

series.opened = series.now = None

# ---- one group on 活動+ -------------------------------------------------------------------------------------
def banners(im):
    """banners of the open group: [(y, finished?, stories only?)], found by the white 還有 of 還有N日"""
    a = rgb(im); c = slide((a[560:1290, 585:700].min(2) > 190).astype(float), LEFT).max(1); h = LEFT.shape[0]; out = []; g = np.asarray(im.convert('L')).astype(float)
    while c.max() > .72:
        k = int(c.argmax()); c[max(0, k - 40):k + 41] = 0; y = 560 + k + h // 2
        o = a[y - 60:y + 5, 716:732]
        if ((o[..., 0] > 200) & (o[..., 1] > 60) & (o[..., 1] < 190) & (o[..., 2] < 90)).mean() > .5: continue  # orange arrow: the head of a group
        t = a[y + 4:y + 22, 130:205].reshape(-1, 3); red, green = (t[:, 0] > t[:, 1] + 40).mean(), (t[:, 1] > t[:, 0] + 40).mean()
        gold = slide(g[max(0, y - 160):y - 70, 100:270], COMPLETE).max() > .7
        out.append((y - 40, gold, red > green and (t.min(1) > 190).mean() > .08))  # white letters: without them it is a banner with no tag, a battle
    return sorted(out)

GEM = np.asarray(pic('gem').convert('RGB').resize((pic('gem').width // 4, pic('gem').height // 4), Image.BOX)).astype(float)
def gem(im):
    """is a crystal among the rewards on 任務獎勵資訊? (.85 = yes)"""
    c = im.convert('RGB').crop((0, 760, 900, 1460)); return float(slide(np.asarray(c.resize((c.width // 4, c.height // 4), Image.BOX)).astype(float), GEM).max())

def rewards_page(im): return '獎勵' in text(im, (230, 190, 860, 300))  # its title 任務獎勵資訊

def pays():
    """詳情 on the list of an event shows what the first reading gives. No 詳情 or no crystal there: nothing to gain (many old stories)"""
    if not until(lambda im: menu(im) and not home(im), 2.5): return False  # back on 活動+: it was a battle stage, not a list
    still(1); c = rgb(look())[440:470, 75:130].reshape(-1, 3).mean(0)
    if not (c[0] > 200 and c[2] > 140): return False
    tap(130, 455, .8); found = False
    if not until(rewards_page, 4): return False  # a banner with the colour of 詳情: a tap on the tabs would open the story below it, and the group closes with the rest unread
    for x in (0, 445, 680):  # its tabs
        if x: tap(x, 600, .4)
        found = until(lambda im: gem(im) > .85, 1.6 if x else 2.5)
        if found: break
    tap(130, 213, .8); until(menu, 3); return bool(found)

def new_story(im):
    """y of a row not read yet: green NEW mark and green bar, or the red word New! on a row with a picture (it blinks: several looks)"""
    m = 0
    for _ in range(5):
        a = rgb(im)
        for y in range(560, 1300, 10):
            c, b = a[y - 22:y + 22, 130:175], a[y - 15:y + 15, 700:760]
            if ((c[..., 1] > c[..., 0] + 25) & (c[..., 1] > c[..., 2] + 25)).mean() > .45 and (b[..., 1] > b[..., 0] + 15).mean() > .6: return y
        c = a[500:1330, 85:175]; m = np.maximum(m, ((c[..., 0] > 190) & (c[..., 1] < 70) & (c[..., 2] < 80)).sum(1)); run = 0
        for k, v in enumerate(m > 12):
            run = run + 1 if v else 0
            if run == 14: return 500 + k + 55
        time.sleep(.15); im = look()

def read_all(seconds=400):
    """from the list of a story event: read what is new -> number of stories that ended with the reward window"""
    n = 0; end = time.time() + seconds; none = bad = 0; opened = False; calm = time.time()  # calm: since when a page we do not know stands there
    while time.time() < end:
        im = look()
        if loading(im): calm = time.time(); time.sleep(.1); continue  # black: loading
        if play.story(im): play.skip_story(); calm = time.time(); continue
        if home(im): return n
        if menu(im):
            if opened: opened = False; bad += 1  # came back without a window: had been read before
            if bad > 1: return n
            y = new_story(im)
            if y: none = 0; opened = True; tap(450, y, .6); until(lambda im: not menu(im), 2); calm = time.time(); continue
            none += 1
            if none > 1: return n
            scroll(500); continue
        L = ocr(im); s = words(L); guard(s)
        if '自動' in s and '援助' in s: raise Stop('a battle, not a story')
        if '日記' in title(im): tap(145, 190, 2.5); continue  # after the last story of a big event
        y = ok_button(im) if re.search('獎勵|送達|略過', s) else None
        if y:
            if opened: n += 1; opened = False; bad = 0  # one or two windows a story, by the game setting 略過故事
            tap(450, y, .7); calm = time.time(); continue
        if '連線中' in s: calm = time.time()
        elif time.time() - calm > 1.5: tap(8, 330, .25); calm = time.time()  # a page that waits for a tap
        time.sleep(.1)
    raise Stop('stories take too long')

def group(all=None, empty=()):
    """on 活動+ with a group just opened: read every story event in it that pays, or until it has given all its crystals; empty: stories known to pay nothing
    -> (crystals, story events that were finished before, stories that pay nothing)"""
    total = 0; none = 0; seen = [np.asarray(h) for h in empty]; old = []; nothing = []
    while none < 4:
        im = look(); S = [(y, done, thumb(im, y + 40)) for y, done, story in banners(im) if story and 600 < y < 1215]
        old += [h for y, done, h in S if done and like(h, seen, .93) is None and like(h, old, .93) is None]
        B = [y for y, done, h in S if not done and like(h, seen, .93) is None]
        if not B: none += 1; scroll(350); continue
        none = 0; seen.append(thumb(im, B[0] + 40)); tap(450, B[0], .8); until(lambda im: not home(im), 3); settle()  # some open with a story of their own
        n = 0
        if pays():
            n = read_all(); total += n; say('   stories', n)
            if not n: old.append(seen[-1])  # its first part had been read before; a battle opens the others
        else: nothing.append(seen[-1])
        if all and total >= all: break  # known from another account: no need to look for more
        for k in range(9):
            settle()  # waits for 連線中 too: a tap on 活動+ while it loads starts the loading over
            if home(look()) and (k or not n): opened = until(banners, 2.5); break
            tap(*((130, 268) if k < 4 and not n else (228, 1520)), .8); until(home, 12 if n else 4)  # 返回 after a story: every group is closed, this one too
        else: raise Stop('no way back to 活動+')
        if not opened: break  # the game closes a group and puts it at the end when all its stories are complete
    return total, len(old), nothing

# ---- the gift box ------------------------------------------------------------------------------------------
def bag():
    """crystals in the top bar; None unless two looks at two sizes agree (476 was once read as 46)"""
    im = look(); r = [re.sub(r'\D', '', text(im, (230, 98, 390, 135), k)) for k in (2, 3, 4)]
    return next((int(x) for x in r if x and r.count(x) > 1), None)

def only_crystals(im): return corr(gray(im.crop((590, 350, 685, 398)), FILTER.shape[::-1]), FILTER) > .85  # the green button says 水晶 (OCR often reads nothing there)

def collect():
    """take every crystal out of the gift box, nothing else -> crystals in the bag"""
    settle()
    for _ in range(4):
        tap(80, 1520, 1.5); settle(); time.sleep(1); tap(813, 828, 2)  # the main page loads for ~6 s and ignores taps until then
        try: wait(lambda im, L: re.search('禮物|領取', text(im, (100, 200, 800, 420))), 8, 'gift box'); break
        except Stop: settle()
    else: raise Stop('gift box did not open')
    if not only_crystals(look()):
        tap(636, 372, 1.8)
        if '顯示' not in text(look(), (60, 250, 840, 430)): raise Stop('no filter window')
        for _ in range(5):  # everything ON, everything OFF, then 水晶. One by one does not work: some open a window of their own
            a = rgb(look()); on = [(x, y) for y in (497, 627, 757, 887) for x in (190, 450, 710) if (x, y) != (710, 887) and np.subtract(*a[y + 14:y + 20, x - 60:x + 60].reshape(-1, 3).mean(0)[:2]) > 0]
            if on == [(190, 757)]: break
            tap(*((450, 1016) if on else (190, 757)), .8)
        tap(320, 1146, 2.5)
        if not only_crystals(look()): raise Stop('filter 水晶 not set')
    for _ in range(40):  # 20 gifts at a time
        tap(330, 372, 1.8)
        if '是否確定一次領取' not in text(look(), (30, 600, 870, 1000)): break
        tap(300, 873, 3.5); im = look(); full = '無法' in text(im, (30, 560, 870, 1000)); y = ok_button(im); y and tap(450, y, 2)
        if full: say('the bag is full (999): the rest stays in the gift box'); break
    n = bag(); say('crystals in the bag:', n); return n

# ---- the run -------------------------------------------------------------------------------------------------
def load(f): return json.load(open(f, encoding='utf-8')) if os.path.exists(f) else []
def save(f, rows):
    with open(f + '.new', 'w', encoding='utf-8') as o: o.write('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False) for r in rows) + '\n]\n')
    os.replace(f + '.new', f)  # never half a file

def account_file(a): return os.path.join(HERE, 'data', f'crystals-{a}.json')

def again(f, tries=3):
    """f(); after a failure once more as it is, then with the game started again (~85 s)"""
    for k in range(tries):
        try: return f()
        except FAILS as x:
            say(type(x).__name__, x)
            if k == tries - 1: raise
            if not k: continue
            time.sleep(20 * k)
            try: login()
            except FAILS as y: say(y)

def wanted(done, known, survey, best=False):  # before: story events this account had finished before the list was made, about 3 crystals each
    """which events to open: not done on this account, and not known to pay nothing; best: only those known to pay well"""
    def f(h):
        if like(h, done, .93): return False
        k = like(h, known, .93)
        if best: return k is not None and k['crystals'] >= 2
        return k is None or (k['crystals'] + k.get('before', 0) > 0 and not survey)
    return f

def run(account, goal, hours, survey):
    mine = account_file(account); done, known = load(mine), load(KNOWN); end = time.time() + hours * 3600; fails = 0; fresh = 0; again0 = []; left = []  # left: unlocked before a failure, their stories come with the next group of the series
    best = not survey  # first the events with 2 crystals and more, then what is left
    def lists(): return mine[:-5] + ('-lists-survey' if survey else '-lists-best' if best else '-lists') + '.json'
    walk.seen = [np.array(h) for h in load(lists())]; walk.save = lambda: save(lists(), [[round(float(v), 3) for v in h] for h in walk.seen])
    emulator(); big_window()
    login() if not menu(screen()) else None
    have = again(collect)
    while time.time() < end:
        if memory_left() < .7: say('STOP: the PC is almost out of memory. Close and start BlueStacks, then run this again: it goes on from here'); break
        if have is not None and have + fresh >= goal and not survey or fresh >= 60:
            have = again(collect); fresh = 0
            if have is not None and have >= goal and not survey: say('GOAL', have); return
        H = series.now = None; t0 = time.time()
        try:
            settle(); H = None; found = series(wanted(done, known, survey, best))
            if found is None and best: say('the good events are done: now the others'); best = False; walk.seen = [np.array(h) for h in load(lists())]; continue
            if found is None:
                say('every event has been seen')
                for f in (lists(), mine[:-5] + '-lists-best.json'): os.path.exists(f) and os.remove(f)
                break
            H, names = found; new = [h for h in left if like(h, [x[0] for x in H], .93) is None]; H = H + new; names = names + [""] * len(new); left = series.opened = []
            K = [like(h, known, .93) for h in H]; sure = all(K) and not any(k.get('before') for k in K)
            n, old, no = group(sum(k['crystals'] for k in K) if sure else None, [t for k in known for t in k.get('empty', ())]); fresh += n; fails = 0; m = len(H)
            if not n and sum(k['crystals'] for k in K if k) >= 2 and like(H[0], again0, .93) is None: again0.append(H[0][0]); say('nothing, but others got crystals here: once more'); left = H; continue
            say(' + '.join(x or '?' for x in names), '->', n, 'crystals,', round(time.time() - t0), 's')
            for h, name in zip(H, names):  # events of one series share the numbers
                e = dict(name=name or '', crystals=round(n / m, 1), seconds=round((time.time() - t0) / m), before=round(old / m, 1), empty=[[round(float(v), 3) for v in t] for t in no], h=[round(float(v), 3) for v in h[0]])
                done.append(e)
                if like(h, known, .93) is None: known.append(e)
            save(mine, done); save(KNOWN, known)
        except FAILS as x:
            fails += 1; say(type(x).__name__, x)
            try: screen().save(os.path.join(HERE, 'data', 'crystals-stop.png'))
            except FAILS: pass
            left += H or (series.opened or [])[:-1]
            H = H or series.now
            if H and fails > 1: done.extend(dict(name='failed', crystals=0, seconds=0, h=[round(float(v), 3) for v in h[0]]) for h in H); save(mine, done)  # twice in a row: leave this one out
            if fails > 5: say('gives up: 6 failures in a row, last picture in data/crystals-stop.png'); break
            if fails == 1 and isinstance(x, Stop) and str(x) != 'no network': continue
            try: again(login)
            except FAILS: break
    say('ends with', again(collect), 'crystals')

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    p = argparse.ArgumentParser(); p.add_argument('what', choices=['run', 'collect', 'status']); p.add_argument('account', nargs='?')
    p.add_argument('--goal', type=int, default=500); p.add_argument('--hours', type=float, default=8); p.add_argument('--survey', action='store_true'); a = p.parse_args()
    if a.what == 'collect': again(collect)
    elif not a.account: p.error('ACCOUNT is missing')
    elif a.what == 'run': run(a.account, a.goal, a.hours, a.survey)
    else: D = load(account_file(a.account)); print(len(D), 'events,', sum(x['crystals'] for x in D), 'crystals,', round(sum(x['seconds'] for x in D) / 60), 'minutes')
