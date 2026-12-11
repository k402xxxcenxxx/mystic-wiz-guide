"""python tools/autoplay/test_quiz.py — choose() picks symbol answers and the one option OCR could not read."""
import quiz

quiz.lookup = lambda q: [(0.9, '○', 'x')]
assert quiz.choose('q', ['×', '○', '△', '□'])[0] == 1
assert quiz.choose('q', ['甲', '', '乙', '丙'])[0] == 1
quiz.lookup = lambda q: [(0.9, '鹿目圓', 'x')]
assert quiz.choose('q', ['鹿目圆', '', '乙', '丙'])[0] == 0
assert quiz.choose('q', ['巴麻美', '美樹沙耶香', '', '曉美焰'])[0] == 2
print('ok')
