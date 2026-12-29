"""python tools/autoplay/test_quiz.py - picking the option by drawing the answer (no emulator needed; needs Windows' Noto Sans TC)."""
import numpy as np
import calc, quiz

quiz.device.ocr = quiz.ocr = lambda images: [[] for _ in images]  # the drawing alone must decide
opt = lambda *texts: [quiz.drawn(t) for t in texts]
pick = lambda answer, *texts, score=0.95: quiz.choose([(score, answer, 'x')], opt(*texts))[0]

assert pick('一氧化碳', '一氧化硫', '一氧化碳', '一氧化氮', '一氧化鈉') == 1  # one character apart
assert pick('IP位置', '電話號碼', '電腦名稱', '使用者名稱', 'ＩＰ位置') == 3   # bank is half-width, the game full-width
assert pick('6個', '１８個', '６個', '１２個', '４個') == 1
assert pick('○', '×', '○', '△', '□') == 1
assert quiz.similarity('米卡莎・阿卡曼', opt('米卡莎·阿卡曼'))[0] > 0.9 and quiz.similarity('DEATH NOTE', opt('ＤＥＡＴＨ　ＮＯＴＥ'))[0] > 0.9  # narrow dot, full-width space
assert pick('黑', '白', '黑', '紅', '藍') == 1
assert pick('長頸鹿', '獅子', '老虎', '大象', '斑馬') is None                    # answer not on screen
assert pick('黑', '白', '黑', '紅', '藍', score=0.4) is None                    # not the same question
# 三國時期的「醫師」: the answer of the closest question (智將) is not on the screen, that of the next one (魏王) is only a guess
k, sure = quiz.choose([(0.83, '諸葛亮', 'x'), (0.77, '曹操', 'y')], opt('孫權', '關羽', '曹操', '華佗')); assert k == 2 and sure < 0.5
assert quiz.choose([(0.83, '諸葛亮', 'x'), (0.81, '曹操', 'y')], opt('孫權', '關羽', '曹操', '華佗'))[1] >= 0.5
# an answer OCR could not read is kept as a picture
saved = quiz.pack(quiz.drawn('鱻'))
assert pick(saved, '魚', '羊', '鱻', '牛') == 2

quiz._bank = None; quiz.LEARNED = 'does-not-exist'; quiz.HERE = 'does-not-exist'
quiz._learn('下列何者是夏天當中最常見的水果?', '芒果')
assert quiz.lookup('下列何者是夏天當中最常見的水果')[0][:2] == (1.0, '芒果')

# characters OCR takes for one another count as the same, with the same list in the app
quiz._learn('連接胎兒與胎盤的帶狀構造稱為什麼?', '臍帶')
assert quiz.lookup('達技胎兒與胎盤的带狀状横造稱為什麼?')[0][0] > 0.95
assert quiz.ALIKE in open(__file__.replace('test_quiz.py', '../../android/app/src/main/kotlin/wiz/hint/Bank.kt'), encoding='utf-8').read()

# the same question but for the quoted word or a 不 is another one
for q, a in (('「鏤」這個字怎麼唸?', 'ㄌㄡˋ'), ('選項中,哪個字是食物?', '魚'), ('選項中,哪個字是食物?', '米'), ('「除算」的英文是什麼?', 'division')): quiz._learn(q, a)
top = lambda q: quiz.lookup(q)[0][0]
assert top('「鏤」這個字怎麼唸?') == 1 and top('「埃」這個字怎麼唸?') < 0.8 and top('選項中,哪個字不是食物?') < 0.8 and top('「乘算」的英文是什麼?') < 0.8
assert quiz.choose(quiz.lookup('選項中,哪個字是食物?'), opt('矢', '米', '弓', '皿'))[0] == 1
assert quiz.choose([(1.0, '遠距離攻擊', 'x'), (0.95, '防禦力高', 'y')], opt('防禦力高', '遠距離攻擊', 'HP最高', '無限放技能'))[0] == 1  # the more similar question decides

# 計算: 10÷5＋8 as the phone reads it, and what cannot be told apart
sums = lambda q, *o: quiz.choose(quiz.lookup(q), opt(*o))[0]
assert sums('10+5+8=0', '9', '11', '10', '8') == 2 and sums('5 10=50', '+', '×', '÷', '-') == 1 and sums('33+4=8餘 口', '3', '2', '1', '0') == 2 and sums('「3X+2=17」。X是多少?', '6', '5', '8', '7') == 1
assert sums('18-(-3) =口', '-6', '-7', '-9', '-8') == 0 and sums('4-5+1=0', '-1', '1', '0', '2') is None
assert not calc.answers('□=6+6x0') and not calc.answers('2017年,哪個國家透過公投,決定脫離歐盟?')

# the file the Android app exports
import json, os, tempfile
with tempfile.TemporaryDirectory() as d:
    quiz.LEARNED, f = os.path.join(d, 'learned.jsonl'), os.path.join(d, 'app.jsonl')
    rows = [dict(q='下列何者正確?', a='甲', opts=list('甲乙丙丁')), dict(q='下列何者正確?', a='戊', opts=list('戊己庚辛')), dict(q='還沒有答案的題目', opts=list('甲乙丙丁'))]
    open(f, 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows))
    quiz.learn(f); quiz.learn(f); assert quiz._read(quiz.LEARNED) == rows[:2]
    # an answer the game proved wrong no longer wins, unless the corrected one is not on the screen
    open(f, 'w', encoding='utf-8').write(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in [dict(q='世界最大的鳥', a='鈉'), {'q': '世界最大的鳥', 'a': '鐵', 'not': '鈉'}]))
    quiz.learn(f); quiz._bank = None; h = quiz.lookup('世界最大的鳥')
    assert quiz.choose(h, opt('鈉', '鋅', '銅', '鐵'))[0] == 3 and quiz.choose(h, opt('鈉', '鋅', '銅', '維生素D'))[0] == 0
print('ok')
