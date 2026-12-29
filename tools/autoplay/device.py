"""Fast, steady access to the BlueStacks emulator: screen grab, tap, OCR. Everything long-lived, nothing spawned per call.

  view()         the current screen, by whichever of the two below is faster right now
  frame()        whole screen from the BlueStacks window on this PC (~20 ms, window resolution, scaled to 900x1600);
                 when the PC's display is off or locked Windows draws only ~4 times a second and this takes ~250 ms
  shot([y0,y1])  exact full-res rows from Android (~110-140 ms, does not depend on the PC's display)
                 BlueStacks loses ~7 MB of the PC's memory with every one (42 GB after two days): for long runs make its window 900x1600 and use frame()
  tap(x, y)      touch event written to the emulator's touch device (~1 ms; `input tap` took 110-400 ms)
  ocr(images)    Windows OCR in one resident PowerShell (~15 ms per crop; a fresh process took ~1 s)

Only the emulator is touched: the serial must start with `emulator-`. A real phone needs WIZ_PHONE=its serial, and then phone.py takes over.
usage: python device.py bench | python device.py tap X Y | python device.py shot FILE"""
import atexit, base64, ctypes, json, os, socket, struct, subprocess, sys, time, zlib
from ctypes import wintypes as W
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ADB = os.path.expandvars(r'%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe')
SERIAL = os.environ.get('ANDROID_SERIAL', 'emulator-5554')
SIZE = (900, 1600)

def adb(*a):  # every tap and capture below starts here
    if not SERIAL.startswith('emulator-'): raise SystemExit(f'device.py only drives the emulator, not {SERIAL}')
    return subprocess.run([ADB, '-s', SERIAL, *a], capture_output=True).stdout

# ---- touch -------------------------------------------------------------------------------------------------
_sh = None
_track = 0

def _shell():
    global _sh, _dev
    if _sh and _sh.poll() is None: return _sh
    devs = adb('shell', 'getevent -p 2>/dev/null').decode(errors='replace').replace('\r', '')
    path = next((b.split('\n', 1)[0].split(': ')[1] for b in devs.split('add device ')[1:] if 'BlueStacks Virtual Touch' in b), None)
    if not path: raise SystemExit('BlueStacks touch device not found (is the emulator running?)')
    _dev = path
    _sh = subprocess.Popen([ADB, '-s', SERIAL, 'shell'], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    atexit.register(_sh.kill)
    return _sh

def _events(*ev):
    raw = b''.join(struct.pack('<qqHHi', 0, 0, *e) for e in ev)
    return "printf '" + ''.join(f'\\x{b:02x}' for b in raw) + f"' > {_dev}"

def tap(x, y, hold=0.05):
    """Portrait 900x1600 coordinates. The touch panel is landscape (screen is rotated 90 degrees)."""
    global _track
    sh = _shell(); _track = _track % 60000 + 1
    rx, ry = round((SIZE[1] - y) / SIZE[1] * 32767), round(x / SIZE[0] * 32767)
    down = _events((3, 0x2f, 0), (3, 0x39, _track), (3, 0x35, rx), (3, 0x36, ry), (1, 0x14a, 1), (0, 0, 0))
    up = _events((3, 0x2f, 0), (3, 0x39, -1), (1, 0x14a, 0), (0, 0, 0))
    sh.stdin.write(f'{down}; sleep {hold}; {up}\n'.encode()); sh.stdin.flush()

def tap2(x, y): adb('shell', f'input tap {x} {y}; input tap {x} {y}')  # two quick taps: aim at an enemy

def swipe(x0, y0, x1, y1, ms=500): adb('shell', 'input', 'swipe', *map(str, (x0, y0, x1, y1, ms)))

def drag(x0, y0, x1, y1, ms=1500): adb('shell', 'input', 'draganddrop', *map(str, (x0, y0, x1, y1, ms)))  # press, wait, move

# ---- screen ------------------------------------------------------------------------------------------------
class _BI(ctypes.Structure):
    _fields_ = [(n, t) for n, t in zip('s w h p bc c si x y u i'.split(), [W.DWORD, W.LONG, W.LONG, W.WORD, W.WORD, W.DWORD, W.DWORD, W.LONG, W.LONG, W.DWORD, W.DWORD])]

_hwnd = None

def _window():
    """The game surface: child window titled HD-Player inside the BlueStacks App Player window."""
    global _hwnd
    u = ctypes.windll.user32
    if _hwnd and u.IsWindow(_hwnd): return _hwnd
    u.SetProcessDPIAware(); found = []
    CB = ctypes.WINFUNCTYPE(ctypes.c_bool, W.HWND, W.LPARAM)
    def title(h):
        b = ctypes.create_unicode_buffer(100); u.GetWindowTextW(h, b, 100); return b.value
    def top(h, _):
        if title(h).startswith('BlueStacks App Player') and u.IsWindowVisible(h):
            u.EnumChildWindows(h, CB(lambda c, _: (title(c) == 'HD-Player' and found.append(c)) or True), 0)
        return True
    u.EnumWindows(CB(top), 0)
    _hwnd = found[0] if found else None
    return _hwnd

def frame(scale=True):
    """PIL image of the screen, or None when the window is minimised / missing (use shot() then)."""
    u, g, h = ctypes.windll.user32, ctypes.windll.gdi32, _window()
    if not h or u.IsIconic(u.GetAncestor(h, 2)): return None
    r = W.RECT(); u.GetClientRect(h, ctypes.byref(r)); w, hh = r.right, r.bottom
    if w < 200 or w > hh: return None
    dc = u.GetDC(h); m = g.CreateCompatibleDC(dc); b = g.CreateCompatibleBitmap(dc, w, hh); old = g.SelectObject(m, b)
    ok = u.PrintWindow(h, m, 3); buf = ctypes.create_string_buffer(w * hh * 4); bi = _BI(40, w, -hh, 1, 32)
    g.GetDIBits(m, b, 0, hh, buf, ctypes.byref(bi), 0)
    g.SelectObject(m, old); g.DeleteObject(b); g.DeleteDC(m); u.ReleaseDC(h, dc)
    if not ok: return None
    im = Image.frombuffer('RGB', (w, hh), buf, 'raw', 'BGRX', 0, 1)
    return im.resize(SIZE, Image.BILINEAR) if scale else im

_cap = None

def _capture():
    """A resident capture loop on the emulator, reached through the adb server's socket (starting adb.exe costs ~50 ms a call)."""
    global _cap
    if _cap: return _cap
    adb('get-state')  # starts the adb server when it is not running
    s = socket.create_connection(('127.0.0.1', 5037), 5)
    for q in ('host:transport:' + SERIAL, 'exec:while read a n; do screencap | tail -c +$a | head -c $n | gzip -1; done'):
        s.sendall(f'{len(q):04x}{q}'.encode())
        if s.recv(4) != b'OKAY': raise RuntimeError(f'adb refused: {q[:40]} (is the emulator running?)')
    _cap = s; return s

def shot(y0=0, y1=SIZE[1]):
    """Exact pixels of rows y0..y1."""
    global _cap
    w, n = SIZE[0], (y1 - y0) * SIZE[0] * 4
    for retry in (True, False):
        try:
            s = _capture(); s.sendall(b'%d %d\n' % (13 + y0 * w * 4, n)); z = zlib.decompressobj(31); raw = []
            while not z.eof:
                d = s.recv(1 << 20)
                if not d: raise OSError('capture stream closed')
                raw.append(z.decompress(d))
            raw = b''.join(raw); break
        except (OSError, zlib.error):
            _cap = None
            if not retry: raise
    if len(raw) != n: raise RuntimeError(f'short screencap: {len(raw)} bytes (screen is not {w}x{SIZE[1]} portrait?)')
    return Image.frombytes('RGB', (w, y1 - y0), raw, 'raw', 'RGBX')

_frame_ok = 0.0  # no frame() before this time: the last one was slow

def view(y0=0, y1=SIZE[1]):
    """Screen-sized picture; only rows y0..y1 are sure to be filled (asking for fewer rows is faster)."""
    global _frame_ok
    if time.perf_counter() >= _frame_ok:
        t = time.perf_counter(); im = frame()
        if im is None or time.perf_counter() - t > 0.1: _frame_ok = time.perf_counter() + 30
        if im: return im
    im = Image.new('RGB', SIZE); im.paste(shot(y0, y1), (0, y0)); return im

# ---- OCR ---------------------------------------------------------------------------------------------------
_ps = None

def _ocr_proc():
    global _ps
    if _ps is None or _ps.poll() is not None:
        _ps = subprocess.Popen(['powershell', '-NoProfile', '-File', os.path.join(HERE, 'ocr.ps1'), '-Serve'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        atexit.register(_ps.kill)
    return _ps

def ocr(images):
    """[PIL image or path] -> [[{text,x,y,w,h}]] (one list of lines per image)."""
    parts = []
    for im in images:
        im = (Image.open(im) if isinstance(im, str) else im).convert('L')
        parts.append(b'%d,%d,' % im.size + base64.b64encode(im.tobytes()))
    if not parts: return []
    p = _ocr_proc(); p.stdin.write(b'|'.join(parts) + b'\n'); p.stdin.flush()
    line = p.stdout.readline().decode('utf-8-sig')
    if not line: raise RuntimeError('OCR process ended')
    return [r['lines'] or [] for r in json.loads(line)]

PHONE = os.environ.get('WIZ_PHONE')
if PHONE: import phone; phone.attach(sys.modules[__name__])

if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'tap': tap(int(sys.argv[2]), int(sys.argv[3])); time.sleep(0.3)
    elif cmd == 'shot': shot().save(sys.argv[2])
    elif cmd == 'bench':
        im = frame() or shot(); crops = [im.crop((100, y, 850, y + 80)) for y in (60, 1330, 1540, 640, 680, 1000)]
        for name, f in (('view', view), ('frame', frame), ('shot', shot), ('shot rows 640-1480', lambda: shot(640, 1480)), ('ocr 6 crops', lambda: ocr(crops))):
            f(); ts = []
            for _ in range(10): s = time.perf_counter(); f(); ts.append((time.perf_counter() - s) * 1000)
            print(f'{name:20s} median {sorted(ts)[5]:4.0f}  max {max(ts):4.0f} ms')
    else: sys.exit(__doc__)
