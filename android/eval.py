"""How well does the app read questions? Runs the debug app on saved question screens and compares it with quiz.py.

  python eval.py FOLDER [SERIAL]     FOLDER = 900x1600 screenshots with a four-choice question; the debug app must be installed and have its bank (open it once)

Every 7th picture is also tried on a 900x1950 canvas, the shape of a tall phone."""
import json, os, subprocess, sys, tempfile, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tools', 'autoplay'))
import quiz
from PIL import Image

if len(sys.argv) < 2: sys.exit(__doc__)
FILES, serial = '/sdcard/Android/data/wiz.hint.debug/files', sys.argv[2] if len(sys.argv) > 2 else 'emulator-5554'
adb = lambda *a: subprocess.run([quiz.ADB, '-s', serial, *a], capture_output=True).stdout.decode('utf-8', 'replace')
ref = {}; names = [f for f in sorted(os.listdir(sys.argv[1])) if f.endswith('.png')]
with tempfile.TemporaryDirectory() as tmp:
    os.mkdir(d := os.path.join(tmp, 'eval'))
    for i, f in enumerate(names):
        im = Image.open(os.path.join(sys.argv[1], f)).convert('RGB'); im.save(os.path.join(d, f), compress_level=1)
        if i % 7 == 0: tall = Image.new('RGB', (900, 1950)); tall.paste(im, (0, 235)); tall.save(os.path.join(d, 'tall-' + f), compress_level=1)
    adb('shell', f'rm -rf {FILES}/eval {FILES}/eval.jsonl; mkdir -p {FILES}'); adb('push', d, FILES + '/'); adb('shell', 'am start -n wiz.hint.debug/wiz.hint.EvalActivity')
for f in names:  # the PC reads them while the app does
    im = Image.open(os.path.join(sys.argv[1], f)).convert('RGB'); lay = quiz.layout(im); crops = quiz.option_crops(im, lay)
    hits = quiz.lookup(quiz.read_question(im, lay)); k, sure = quiz.choose(hits, [quiz.ink(c) for c in crops], crops)
    ref[f] = k + 1 if k is not None and hits[0][0] >= 0.8 and sure >= 0.5 else None
end = time.time() + 300
while not (out := adb('shell', f'cat {FILES}/eval.jsonl 2>/dev/null')) and time.time() < end: time.sleep(1)
adb('shell', f'rm -rf {FILES}/eval {FILES}/eval.jsonl')
rows = [json.loads(l) for l in out.splitlines()]; known = [r for r in rows if r.get('known')]
other = [r for r in known if ref[r['f'].removeprefix('tall-')] not in (None, r['pick'])]
for r in other: print('differs from quiz.py:', r['f'], r['pick'], r['a'], r['q'])
print(f"{len(rows)} screens, question found on {sum('y' in r for r in rows)}, sure of {len(known)} (quiz.py: {sum(v is not None for v in ref.values())} of {len(ref)}), median {sorted(r['ms'] for r in rows)[len(rows) // 2]} ms")
texts = [t for r in rows for t in r.get('opts', [])]; print(f"{sum(not t for t in texts)} of {len(texts)} option texts not readable")
assert rows and all('y' in r for r in rows) and len(known) >= 0.9 * len(rows) and not other
