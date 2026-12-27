"""Let stage.py, play.py, quiz.py and team.py work on a real phone (1440x3120) instead of the emulator.

Off unless the environment variable WIZ_PHONE holds the phone's serial (adb devices); without it device.py refuses every phone.
  WIZ_PHONE=SERIAL python stage.py see            for example
  python phone.py stop                            close the picture window when done

Safe by design: the picture comes from a view-only scrcpy window (--no-control). A tap is only made while the game is in front, checked on the phone
in the same command, and no picture is handed out while another app is in front, so nothing private is read or saved.
Coordinates are the emulator's 900x1600: the question screen lies exactly the same, phone row = 1.6 y + OFF. The rest of the battle screen
is a little lower or higher (stage.py and team.py hold those places)."""
import ctypes, glob, os, shutil, subprocess, sys, threading, time
from ctypes import wintypes as W
from PIL import Image

K, OFF, SIZE = 1.6, 376, '1440x3120'
TITLE = 'WIZPHONE'
GAME = 'dumpsys window 2>/dev/null | grep mCurrentFocus | grep -q tw.sonet.wiz'
ALLOWED = {'device.py', 'stage.py', 'play.py', 'quiz.py', 'team.py', 'test_phone_play.py'}  # the others tap at places nobody has checked on a phone

def scrcpy():
    """Folder of scrcpy.exe (its own adb.exe lies next to it)."""
    f = shutil.which('scrcpy') or next(iter(sorted(glob.glob(os.path.expandvars(r'%USERPROFILE%\Downloads\scrcpy*\**\scrcpy.exe'), recursive=True), reverse=True)), None)
    if not f: raise SystemExit('scrcpy.exe not found (put it on the PATH or in Downloads)')
    return os.path.dirname(f)

def window(): return ctypes.windll.user32.FindWindowW(None, TITLE)

def print_window(d, h):
    """PrintWindow of the mirror -> 900x1950, the whole phone. d = device.py, for its bitmap header."""
    u, g = ctypes.windll.user32, ctypes.windll.gdi32; r = W.RECT(); u.GetClientRect(h, ctypes.byref(r)); w, hh = r.right, r.bottom
    if w < 200: return None
    dc = u.GetDC(h); m = g.CreateCompatibleDC(dc); b = g.CreateCompatibleBitmap(dc, w, hh); old = g.SelectObject(m, b)
    ok = u.PrintWindow(h, m, 3); buf = ctypes.create_string_buffer(w * hh * 4); bi = d._BI(40, w, -hh, 1, 32); g.GetDIBits(m, b, 0, hh, buf, ctypes.byref(bi), 0)
    g.SelectObject(m, old); g.DeleteObject(b); g.DeleteDC(m); u.ReleaseDC(h, dc)
    if not ok: return None
    im = Image.frombuffer('RGB', (w, hh), buf, 'raw', 'BGRX', 0, 1); return im if (w, hh) == (900, 1950) else im.resize((900, 1950), Image.BILINEAR)

def attach(d):
    """Replace adb, tap, swipe, view and shot of device.py by the phone's."""
    serial = d.PHONE; me = os.path.basename(sys.argv[0] or '')
    if me and me not in ALLOWED: raise SystemExit(f'{me} is not made for a phone (WIZ_PHONE is set)')
    home = scrcpy(); exe = os.path.join(home, 'adb.exe'); sh = {}; seen = {'t': 0.0, 'ok': None}

    def adb(*a): return subprocess.run([exe, '-s', serial, *a], capture_output=True).stdout

    def shell():
        if sh.get('p') is None or sh['p'].poll() is not None:
            size = adb('shell', 'wm size').decode(errors='replace')
            if SIZE not in size: raise SystemExit(f'phone {serial}: {size.strip() or "not connected"}; only {SIZE} screens are measured')
            sh['p'] = subprocess.Popen([exe, '-s', serial, 'shell'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL); d.atexit.register(sh['p'].kill)
        return sh['p']

    def touch(cmd):
        """Run an input command on the phone, only while the game is in front."""
        s = shell(); s.stdin.write(f'if {GAME}; then {cmd}; echo ok; else echo no; fi\n'.encode()); s.stdin.flush()
        if s.stdout.readline().strip() != b'ok': raise SystemExit('the game is not in front on the phone: no tap was made')

    px = lambda x, y: f'{round(x * K)} {round(y * K) + OFF}'
    def tap(x, y, hold=0): touch('input tap ' + px(x, y))
    def tap2(x, y): touch(f'input tap {px(x, y)}; input tap {px(x, y)}')
    def swipe(x0, y0, x1, y1, ms=500): touch(f'input swipe {px(x0, y0)} {px(x1, y1)} {ms}')
    def drag(x0, y0, x1, y1, ms=1500): touch(f'input draganddrop {px(x0, y0)} {px(x1, y1)} {ms}')

    def watch():
        """Ask the phone once a second which app is in front (in its own shell, so that pictures stay quick)."""
        p = subprocess.Popen([exe, '-s', serial, 'shell', f'while true; do if {GAME}; then echo ok; else echo no; fi; sleep 1; done'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL); d.atexit.register(p.kill)
        for line in p.stdout: seen.update(ok=line.strip() == b'ok', t=time.time())

    def frame(scale=True):
        """The whole phone, 900x1950. Stops when another app is in front."""
        if seen['ok'] is None and 'w' not in sh:
            shell(); sh['w'] = threading.Thread(target=watch, daemon=True); sh['w'].start()
        end = time.time() + 6
        while time.time() - seen['t'] > 5 and time.time() < end: time.sleep(0.05)
        if not seen['ok'] or time.time() - seen['t'] > 5: raise SystemExit('the game is not in front on the phone (or the phone is not connected): nothing was read')
        if not window():
            subprocess.Popen([os.path.join(home, 'scrcpy.exe'), '-s', serial, '--no-control', '--no-audio', '--window-title', TITLE, '--window-borderless', '--window-x', '0', '--window-y', '0', '--window-width', '900',
                              '--window-height', '1950', '--max-size', '1952', '--video-bit-rate', '24M', '--max-fps', '60'], cwd=home, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            end = time.time() + 15
            while not window() and time.time() < end: time.sleep(0.2)
            time.sleep(1.5)  # its first pictures are black
        im = print_window(d, window())
        if im is None: raise SystemExit('the picture window of the phone does not answer')
        return im

    TOP = round(OFF / K)
    def view(y0=0, y1=1600): return frame().crop((0, TOP, 900, TOP + max(1600, y1)))
    def shot(y0=0, y1=1600): return frame().crop((0, TOP + y0, 900, TOP + y1))
    d.SERIAL, d.ADB = serial, exe
    d.adb, d._shell, d.tap, d.tap2, d.swipe, d.drag, d.frame, d.view, d.shot = adb, shell, tap, tap2, swipe, drag, frame, view, shot

if __name__ == '__main__':
    if sys.argv[1:] != ['stop']: sys.exit(__doc__)
    h = window(); print('closed' if h and ctypes.windll.user32.PostMessageW(h, 0x10, 0, 0) else 'no picture window')
