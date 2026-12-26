"""Play a whole stage from a hands file (sim/runs/.../*.txt) on the emulator and keep the records.

  python play.py RUN HANDS.txt 水 [--log] [--snap] [--turns N] [--seconds S] [--no-pass]   play from the genre-select screen; 水 = the team's attribute
  python play.py RUN --finish                                         from the result screen back to the stage list

A hands line "2. 集火中→2PSS1、3PSS1→答水題" means: aim at the middle enemy, spirits 2 and 3 use skill 1, answer a 水 question.
When the plan of a battle is used up, it goes on answering questions of the team's attribute. --log also reads the damage log of each turn, --snap the enemies of each battle.
PASS is used on unknown questions; --no-pass keeps it (after a PASS hard questions give no critical hits for a while).
Every step is one line in data/stages/RUN/play.jsonl, with a picture at the start of each turn."""
import json, os, re, sys, time
import numpy as np
import device, quiz, stage

COLORS = '火水雷光闇'

def parse(text):
    """Hands text -> per battle a list of steps: ('target','中') ('ss',2,1) ('answer','水')."""
    out = []
    for line in text.splitlines():
        if re.match(r'\s*(R\d+|\d+戰|王)', line): out.append([]); continue
        m = re.match(r'\s*\d+[.．]\s*(.+)', line)
        if not m: continue
        for part in re.split(r'→|、', m[1]):
            if t := re.match(r'集火(.)', part): out[-1].append(('target', t[1]))
            elif t := re.match(r'(\d)PSS(\d)', part): out[-1].append(('ss', int(t[1]), int(t[2])))
            elif t := re.match(r'答(.)題', part): out[-1].append(('answer', t[1]))
            else: raise ValueError(f'unknown step {part!r} in {line!r}')
    return out

def pick(buttons, want, own):
    """Genre button for a colour: a plain one first, then one that holds it. A colour that is not the team's = only charge, so a button without `own`."""
    B = [(i, (b['attr'] or '').split('/'), len(b['bonus'])) for i, b in enumerate(buttons) if b['genre']] or [(i, (b['attr'] or '').split('/'), 9) for i, b in enumerate(buttons)]  # no genre name: LIVE questions
    if want != own: B = [x for x in B if own not in x[1]] or B
    else: B = [x for x in B if own in x[1]] or B
    return min(B, key=lambda x: (len(x[1]), x[2], x[0]))[0]

def story(im): r, g, b = im.convert('RGB').getpixel((695, 100)); return r > 190 and 60 < g < 150 and b < 60  # the orange MENU button

def skip_story(): device.tap(785, 100); time.sleep(.45); device.tap(785, 215); time.sleep(.6); device.tap(300, 920); time.sleep(1.2)

def wait_turn(limit=90):
    """'ready' on the genre-select screen, 'out' on the reward screen; skips the stories before a boss and after it, 'stuck' otherwise."""
    end = time.time() + limit; calm = looks = 0
    while time.time() < end:
        im = device.view(); calm = calm + 1 if stage.ready(im) else max(0, calm - 0.5)
        looks += 1
        if calm >= 3: return 'ready'
        if not calm and looks % 20 == 0:
            im = device.shot()
            if story(im): skip_story(); continue
            if re.search('獲得|通關|再次|GRADE|Complete', ''.join(l['text'] for l in device.ocr([im])[0]).replace(' ', '')): return 'out'
        time.sleep(0.15)
    return 'stuck'

def status(log):
    """Battle number and quest figures from the menu, and with log the damage of the last turn."""
    for _ in range(3):
        p = stage.open_panel(*stage.MENU)
        if p: break
        time.sleep(0.6)
    else: return None, None  # the battle has ended meanwhile
    D = None
    try: q = stage.read_menu(p)
    except ValueError: return None, None  # another window: the rewards
    if '/' not in (q['battle'] or ''): return None, None
    if log and int(q['asked'] or 0) + log > 1: D = stage.damage_log(); p = None if stage.wait_dim(False, 1) else stage.steady()  # closes the menu too
    try:
        if p: stage.close(p, 'back')
    except SystemExit: return None, None  # the battle ended while the menu was open
    return q, D

def play(run, hands, own, log=False, turns=40, seconds=3000, snaps=False, may_pass=True):
    d = os.path.join(stage.RUNS, run); os.makedirs(d, exist_ok=True); f = os.path.join(d, 'play.jsonl'); plan = parse(open(hands, encoding='utf-8').read())
    end = time.time() + seconds; n = len(quiz._read(f)); acted = 0
    done = quiz._read(f); battle = done[-1]['battle'] if done else 0; at = done[-1]['next'] if done else 0  # go on where the last call stopped
    say = lambda **k: (quiz.append(f, dict(k, t=time.strftime('%F %T'))), print(' '.join(f'{a}={b}' for a, b in k.items() if b not in (None, [], '')), flush=True))
    while turns > 0 and time.time() < end:
        w = wait_turn()
        if w != 'ready': print(w); return w
        q, D = status(log and acted)
        if not q: continue
        b = int((q['battle'] or f'{battle or 1}/4').split('/')[0])
        if b != battle:
            battle, at = b, 0
            if snaps: stage.snap(run, True, label=f'battle {b}')
        steps = plan[b - 1] if b <= len(plan) else []; im = device.shot(); im.save(os.path.join(d, f'p{n:03d}.png')); found = stage.orbs(im); xs = sorted(x for x, y in found)
        head = dict(n=n, battle=b, enemies=[[round(stage.hp_ratio(im, o), 3), t] for o, t in zip(found, stage.attack_turns(im, found))], chain=stage.chain(im), correct=q['correct'], asked=q['asked'], excellent=q['excellent'], hits=stage.damage_text(D) if D else None); n += 1; did = []
        while True:  # the skills of this turn, then its answer
            step = steps[at] if at < len(steps) else ('answer', own); at += 1
            if step[0] == 'answer': break
            if step[0] == 'target':
                k = {'左': 100, '中': 380, '右': 690}[step[1]]; x, y = min(found, key=lambda o: abs(o[0] - k)); device.adb('shell', f'input tap {x + 110} {y - 190}; input tap {x + 110} {y - 190}'); time.sleep(1); did.append('集火' + step[1]); continue
            p = stage.open_panel(stage.SPIRIT_X[step[1] - 1], stage.SPIRIT_Y); s = f'{step[1]}SS{step[2]}'
            if not p: did.append(s + ' 沒開'); continue
            L = [l for l in stage.lines(p, (60, 800, 860, 1400)) if '發動技能' in l['text'].replace(' ', '')]; k = L[min(step[2], len(L)) - 1] if L else None
            if not k or np.asarray(p.crop((int(k['x']) - 40, int(k['y']) - 6, int(k['x']) - 10, int(k['y']) + 20)).convert('RGB')).astype(int).max(axis=2).mean() < 130: stage.close(p, 'x'); did.append(s + ' 不能用'); continue
            device.tap(450, int(k['y'] + k['h'] / 2)); did.append(s); time.sleep(1.2); w = wait_turn(); acted = 1
            if w != 'ready': say(**head, did=did, next=at); print(w); return w
            q2, _ = status(0)  # the skill may have ended the battle: the next one has its own plan
            if not q2 or int((q2['battle'] or str(b)).split('/')[0]) != b: step = None; break
        if step is None: say(**head, did=did, next=at); acted = 0; continue
        left = int(m[1]) if (m := re.search(r'(\d)/3', ''.join(q['other']))) else 0
        while True:
            full = device.shot(); B = stage.genres([full] + [device.view(980, 1440) for _ in range(9)], d, f'p{n:03d}'); k = pick(B, step[1], own)
            a = quiz.turn(*stage.GENRE[k], 0.3, may_pass and left > 0) or {}
            if not a.get('passed'): break
            left -= 1; did.append('PASS ' + a['q'][:16]); time.sleep(1)
            if wait_turn() != 'ready': break
        acted = 1; turns -= 1
        say(**head, did=did, button=f"{B[k]['attr']} {B[k]['genre']}", bonus=len(B[k]['bonus']), right=a.get('correct'), took=a.get('took'), known=a.get('known'), q=a.get('q'), a=a.get('a'), next=at); time.sleep(1.2)
    return 'more'

def red_button(im, x0=370, x1=530):
    """y of a red button in the middle of the screen (an OK that the OCR missed), or None."""
    a = np.asarray(im.convert('RGB')).astype(int)[700:1150, x0:x1]; rows = np.flatnonzero(((a[..., 0] > 180) & (a[..., 1] < 125) & (a[..., 2] < 100)).mean(axis=1) > 0.6)
    run = max(np.split(rows, np.flatnonzero(np.diff(rows) > 1) + 1), key=len); return 700 + int(run.mean()) if 40 < len(run) < 90 else None

def finish(run, seconds=100):
    """Close the reward windows, read the result, go back to the stage list. Never taps on a window that speaks of crystals or shopping."""
    end = time.time() + seconds; read = 0; seen = []
    while time.time() < end:
        im = device.shot()
        if stage.ready(im) and (time.sleep(1.5) or stage.ready(device.shot())) and (time.sleep(1.5) or stage.ready(device.shot())): print('still in battle'); return 'battle'
        L = [(l['text'].replace(' ', ''), l['x'] + l['w'] / 2, l['y'] + l['h'] / 2) for l in device.ocr([im])[0]]; t = ''.join(l[0] for l in L)
        if re.search('消耗.{0,3}水晶|購買|接續|儲值', t): print('GUARD', t[:200]); return 'guard'
        if story(im): skip_story(); continue
        ok = [(x, y) for k, x, y in L if re.fullmatch(r'[\W一]*(O[KI]|0K)[\W一]*', k) and 380 < x < 520]  # 一: the button's frame, read as a letter
        if '答對問題' in t and '獲得EXP' not in t: device.tap(454, 1385); time.sleep(2); continue  # 問答手冊 left open
        if '收集所有精靈' in t or '主頁面' in t: print('list'); return 'list'  # the last stage of a level can lead to the main menu
        if not ok and (y := red_button(im)): ok = [(450, y)]
        if ok: seen.append(t[:120]); im.save(os.path.join(stage.RUNS, run, f'win{len(seen)}.png')); device.tap(450, int(min(y for x, y in ok))); time.sleep(1.5); continue
        if 'GRADE' in t or '累積P' in t: im.save(os.path.join(stage.RUNS, run, 'grade.png')); device.tap(306, 1380); time.sleep(2); continue
        if '獲得EXP' in t and any(re.search('O[KI]|0K', k) and 230 < x < 380 and y > 1300 for k, x, y in L):  # the grey 再次挑戰 is often not read
            if read < 2:
                im.save(os.path.join(stage.RUNS, run, 'result.png'))
                try: s = stage.result(run); read = 2; print(s['score']); print('\n'.join(h for h in s['hits'] if '回復' not in h))
                except SystemExit as e: print('result:', e); read += 2 if '手冊' in str(e) else 1; time.sleep(2)  # the figures were still counting
                continue
            device.tap(310, 1373); time.sleep(2); continue
        device.tap(8, 330); time.sleep(1)  # an empty spot: speeds up the counting figures
    print('time is up', t[:200]); return 'stuck'

if __name__ == '__main__':
    arg = lambda k, d: type(d)(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d
    if '--finish' in sys.argv: finish(sys.argv[1], arg('--seconds', 100))
    elif len(sys.argv) > 3: print(play(sys.argv[1], sys.argv[2], sys.argv[3], '--log' in sys.argv, arg('--turns', 40), arg('--seconds', 3000), '--snap' in sys.argv, '--no-pass' not in sys.argv))
    else: sys.exit(__doc__)
