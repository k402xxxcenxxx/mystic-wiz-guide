"""Play a whole stage from a hands file (sim/runs/.../*.txt) on the emulator and keep the records.

  python play.py RUN HANDS.txt 水 [--log] [--snap] [--turns N] [--seconds S] [--no-pass]   play from the genre-select screen; 水 = the team's attribute
  python play.py RUN HANDS.txt 火 --watch [--button N] [--fast]        one turn for a battle that must not be lost (first clear, somebody's own account): see below
  python play.py RUN --finish                                         from the result screen back to the stage list

A hands line "2. 集火中→2PSS1、3PSS1→答水題" means: aim at the middle enemy, spirits 2 and 3 use skill 1, answer a 水 question.
When the plan of a battle is used up, it goes on answering questions of the team's attribute. --log also reads the damage log of each turn, --snap the enemies of each battle.
PASS is used on unknown questions, and to get a new board when no button fits the plan; --no-pass keeps it (after a PASS hard questions give no critical hits for a while).
--watch plays one turn of the plan and prints the whole state after it with warnings (stage.py see). It stops before the answer, and goes on from the same step next time, when a
skill cannot be used, when no button fits the plan (choose one with --button N, 1-4) or when the plan has no more lines. An unknown question is put to you (quiz.py reply): start the
turn in the background, then `python quiz.py reply` to wait, `python quiz.py reply 3` or `reply p` to answer. --fast = PASS at once instead, for turns that need a quick answer.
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
        turn = []
        for part in re.split(r'→|、', m[1].strip()):
            if t := re.fullmatch(r'集火(.)', part): turn.append(('target', t[1]))
            elif t := re.fullmatch(r'(\d)PSS(\d)', part): turn.append(('ss', int(t[1]), int(t[2])))
            elif t := re.fullmatch(r'答(.)題(?:集火(.))?', part): turn.append(('answer', t[1])); t[2] and turn.insert(0, ('target', t[2]))  # the simulator aims for the whole turn too
            else: raise ValueError(f'unknown step {part!r} in {line!r}')
        out[-1] += turn
    return out

def fits(b, want, own):
    """Is it sure that this button has the wanted colour? A colour that is not the team's = only charge, so a button without `own`. Not sure: LIVE buttons (several colours and no genre name)."""
    A = (b['attr'] or '').split('/'); return bool(b['genre'] or b['attr'] and len(A) == 1) and (own in A) == (want == own)

def has(b, want): return want in (b['attr'] or '')

def pick(buttons, want, own):
    """Genre button for a colour: a plain one first, then one that holds it."""
    R = range(len(buttons)); B = [i for i in R if fits(buttons[i], want, own)] or [i for i in R if buttons[i]['genre']] or R
    return min(B, key=lambda i: (not buttons[i]['genre'], len((buttons[i]['attr'] or '').split('/')), len(buttons[i]['bonus']), i))

def how(fit, charge, left):
    """quiz.turn's skip: a button that does not fit the plan costs a PASS (a new board); without one left, a turn that must not attack is answered wrong."""
    return 'always' if not fit and left > 0 else 'wrong' if not fit and charge else left > 0

def story(im):
    """The orange MENU button of a story. Its white letters count too: the orange sky behind a result window looked like the button, and skip_story then switched 自動販賣 on."""
    if device.PHONE: return False
    im = im.convert('RGB'); r, g, b = im.getpixel((695, 100))
    return r > 190 and 60 < g < 150 and b < 60 and (np.asarray(im.crop((740, 82, 880, 120))).min(2) > 215).mean() > 0.05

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
            if stage.talk(im): device.tap(300, stage.talk(im)); looks = 12; continue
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

def play(run, hands, own, log=False, turns=40, seconds=3000, snaps=False, may_pass=True, watch=False, button=None, fast=False):
    d = os.path.join(stage.RUNS, run); os.makedirs(d, exist_ok=True); f = os.path.join(d, 'play.jsonl'); plan = parse(open(hands, encoding='utf-8').read())
    end = time.time() + seconds; n = len(quiz._read(f)); acted = 0
    done = quiz._read(f); battle = done[-1]['battle'] if done else 0; at = done[-1]['next'] if done else 0  # go on where the last call stopped
    if done and battle and at > len(plan[battle - 1] if battle <= len(plan) else []): return print(f'手順檔第 {battle} 戰的步數比已經打過的 {at} 步少：換手順檔時要保留前面打過的行') or 'plan'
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
        steps = plan[b - 1] if b <= len(plan) else []; im = device.shot(); im.save(os.path.join(d, f'p{n:03d}.png')); found = stage.orbs(im)
        head = dict(n=n, battle=b, enemies=[[round(stage.hp_ratio(im, o), 3), t] for o, t in zip(found, stage.attack_turns(im, found))], chain=stage.chain(im), correct=q['correct'], asked=q['asked'], excellent=q['excellent'], hits=stage.damage_text(D) if D else None); n += 1; did = []; stop = None
        while True:  # the skills of this turn, then its answer
            if stop: break
            if watch and at >= len(steps): stop = '手順檔這一戰沒有下一步了'; break
            step = steps[at] if at < len(steps) else ('answer', own); at += 1
            if step[0] == 'answer': break
            if step[0] == 'target':
                k = {'左': 100, '中': 380, '右': 690}[step[1]]; device.tap2(*stage.body(min(found, key=lambda o: (o[2] > 1 and o[1] < 400, abs(o[0] - k))))); time.sleep(1); did.append('集火' + step[1]); continue
            p = stage.open_panel(stage.SPIRIT_X[step[1] - 1], stage.SPIRIT_Y); s = f'{step[1]}SS{step[2]}'
            if not p: did.append(s + ' 沒開'); stop = watch and s + ' 的視窗沒開'; continue
            y = stage.skill_button(p, step[2])
            if not y: stage.close(p, 'x'); did.append(s + ' 不能用'); stop = watch and s + ' 現在不能放'; continue
            device.tap(450, y); did.append(s); time.sleep(1.2)
            if '技能反彈' in ''.join(l['text'] for l in device.ocr([device.shot().crop((0, 560, 900, 860))])[0]).replace(' ', ''):
                if watch: stop = '敵人有技能反彈，遊戲在問要不要放'; continue
                device.tap(300, 962); did.append('按是（反彈）'); time.sleep(1)  # the plan was simulated with the counterattack
            w = wait_turn(); acted = 1
            if w != 'ready': say(**head, did=did, next=at); print(w); return w
            q2, _ = status(0)  # the skill may have ended the battle: the next one has its own plan
            if not q2 or int((q2['battle'] or str(b)).split('/')[0]) != b: step = None; break
        if stop: say(**head, did=did, stopped=stop, next=at - (' 的視窗沒開' in stop or '不能放' in stop)); return 'stopped'
        if step is None:
            say(**head, did=did, next=at); acted = 0
            if watch: print(stage.brief(stage.snap(run, label='next battle')) if wait_turn() == 'ready' else 'out'); return 'next battle'
            continue
        left = stage.passes(q) or 0
        while True:
            full = device.shot(); B = stage.genres([full] + [device.view(980, 1440) for _ in range(9)], d, f'p{n:03d}'); k = button - 1 if button else min(range(4), key=lambda i: (not has(B[i], step[1]), len(B[i]['attr'] or ''), i)) if watch else pick(B, step[1], own); fit = has(B[k], step[1]) if watch else fits(B[k], step[1], own); skip = how(fit, step[1] != own, left if may_pass else 0)
            if watch and not (fit or button):
                say(**head, did=did, stopped=f'沒有符合「{step[1]}」的題目：' + '｜'.join(f"{i + 1} {b['attr']} {b['genre']}" for i, b in enumerate(B)) + f'（PASS 剩 {left}）', next=at - 1); return 'stopped'
            if watch: skip = left > 0 if fast else 'ask' if left > 0 else False
            a = quiz.turn(*stage.GENRE[k], 0.3, skip) or {}
            if not a.get('passed'): break
            left -= 1; did.append('PASS ' + a['q'][:16]); time.sleep(1)
            if wait_turn() != 'ready': break
        acted = 1; turns -= 1
        say(**head, did=did, button=f"{B[k]['attr']} {B[k]['genre']}", bonus=len(B[k]['bonus']), right=a.get('correct'), took=a.get('took'), known=a.get('known'), q=a.get('q'), a=a.get('a'), next=at); time.sleep(1.2)
        if watch:
            w = wait_turn(); print(w if w != 'ready' else stage.brief(stage.snap(run, label='after'))); return w
    return 'more'

def grade_ok(im):
    """y of the red OK of the GRADE window: its height differs from event to event."""
    a = np.asarray(im.convert('RGB')).astype(int)[1200:1480, 215:265]; r = np.flatnonzero(((a[..., 0] > 140) & (a[..., 0] > a[..., 1:].max(axis=2) + 70)).mean(axis=1) > 0.55)
    run = max(np.split(r, np.flatnonzero(np.diff(r) > 6) + 1), key=len); return 1200 + int(run[0] + run[-1]) // 2 if 50 < len(run) < 80 else None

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
        if re.search('答對問題|跳過的問題', t) and '獲得EXP' not in t: device.tap(454, 1385); time.sleep(2); continue  # 問答手冊 left open
        if '收集所有精靈' in t or '主頁面' in t or '過關隊伍' in t: print('list'); return 'list'  # the last stage of a level can lead to the main menu
        if not ok and (y := stage.red_button(im, 700, 1150, 370, 530)): ok = [(450, y)]
        if ok: seen.append(t[:120]); im.save(os.path.join(stage.RUNS, run, f'win{len(seen)}.png')); device.tap(450, int(min(y for x, y in ok))); time.sleep(1.5); continue
        if 'GRADE' in t or '累積P' in t: im.save(os.path.join(stage.RUNS, run, 'grade.png')); device.tap(306, grade_ok(im) or 1380); time.sleep(2); continue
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
    if '--finish' in sys.argv and device.PHONE: sys.exit('the result windows have not been checked on a phone: close them by eye')
    if '--finish' in sys.argv: finish(sys.argv[1], arg('--seconds', 100))
    elif len(sys.argv) > 3:
        watch = '--watch' in sys.argv
        if watch: open(quiz.ASK + '.on', 'w').close()  # quiz.py reply waits as long as this is there
        try: print(play(sys.argv[1], sys.argv[2], sys.argv[3], '--log' in sys.argv, arg('--turns', 40), arg('--seconds', 3000), '--snap' in sys.argv, '--no-pass' not in sys.argv, watch, arg('--button', 0), '--fast' in sys.argv))
        finally: watch and os.remove(quiz.ASK + '.on')
    else: sys.exit(__doc__)
