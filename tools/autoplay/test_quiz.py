"""python tools/autoplay/test_quiz.py - picking the option by drawing the answer (no emulator needed; needs Windows' Noto Sans TC)."""
import numpy as np
import quiz

quiz.device.ocr = quiz.ocr = lambda images: [[] for _ in images]  # the drawing alone must decide
opt = lambda *texts: [quiz.drawn(t) for t in texts]
pick = lambda answer, *texts, score=0.95: quiz.choose([(score, answer, 'x')], opt(*texts))[0]

assert pick('一氧化碳', '一氧化硫', '一氧化碳', '一氧化氮', '一氧化鈉') == 1  # one character apart
assert pick('IP位置', '電話號碼', '電腦名稱', '使用者名稱', 'ＩＰ位置') == 3   # bank is half-width, the game full-width
assert pick('6個', '１８個', '６個', '１２個', '４個') == 1
assert pick('○', '×', '○', '△', '□') == 1
assert pick('黑', '白', '黑', '紅', '藍') == 1
assert pick('長頸鹿', '獅子', '老虎', '大象', '斑馬') is None                    # answer not on screen
assert pick('黑', '白', '黑', '紅', '藍', score=0.4) is None                    # not the same question
# an answer OCR could not read is kept as a picture
saved = quiz.pack(quiz.drawn('鱻'))
assert pick(saved, '魚', '羊', '鱻', '牛') == 2

quiz._bank = None; quiz.LEARNED = 'does-not-exist'; quiz.HERE = 'does-not-exist'
quiz._learn('下列何者是夏天當中最常見的水果?', '芒果')
assert quiz.lookup('下列何者是夏天當中最常見的水果')[0][:2] == (1.0, '芒果')

# the file the Android app exports
import json, os, tempfile
with tempfile.TemporaryDirectory() as d:
    quiz.LEARNED, f = os.path.join(d, 'learned.jsonl'), os.path.join(d, 'app.jsonl')
    rows = [dict(q='下列何者正確?', a='甲', opts=list('甲乙丙丁')), dict(q='下列何者正確?', a='戊', opts=list('戊己庚辛')), dict(q='還沒有答案的題目', opts=list('甲乙丙丁'))]
    open(f, 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows))
    quiz.learn(f); quiz.learn(f); assert quiz._read(quiz.LEARNED) == rows[:2]
print('ok')
