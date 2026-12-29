"""計算 questions: 7－4＋3＝□, 5 □ 10＝50, 33÷4＝8餘□, 「3X＋2＝17」。X是多少? The app has the same rules in Calc.kt."""
import itertools, re, unicodedata

SAME = str.maketrans({c: b for b, a in {'-': '一—–−ー亠‐―─', '+': '十', 'x': '✕×XⅩ乂✖', '□': '囗口ロ', '0': 'Oo〇', '1': 'lI|', '8': 'B', '/': '÷:'}.items() for c in a})

def value(s):
    """The value of a formula of numbers, + - * / and ( ); None when it is something else."""
    p = 0
    def atom():
        nonlocal p
        if s[p] == '-': p += 1; return -atom()
        if s[p] == '(':
            p += 1; v = add(); p += 1
            if s[p - 1] != ')': raise ValueError
            return v
        q = p
        while p < len(s) and s[p].isdigit(): p += 1
        return float(s[q:p])
    def mul():
        nonlocal p
        v = atom()
        while p < len(s) and s[p] in '*/': p += 1; v = v * atom() if s[p - 1] == '*' else v / atom()
        return v
    def add():
        nonlocal p
        v = mul()
        while p < len(s) and s[p] in '+-': o = s[p]; p += 1; w = mul(); v = v + w if o == '+' else v - w
        return v
    try: v = add(); return v if p == len(s) else None
    except (ValueError, IndexError, ZeroDivisionError): return None

def same(a, b): return a is not None and b is not None and abs(a - b) < 1e-6

def answers(q):
    """All answers a formula may have, [] for other questions. The phone's OCR takes ÷ for + or -, and loses boxes and minus signs: every reading is tried, the options tell which was right."""
    s = re.sub(r'\s*([-+x/()=])\s*', r'\1', re.sub('=+', '=', unicodedata.normalize('NFKC', q).translate(SAME)).strip()); var = re.search('x?是多少', s)
    if var: s = re.sub(r'[「」。.,\s]', '', s[:var.start()])
    if m := re.fullmatch(r'(\d+)[-+/](\d+)=(\d+)\s*[餘余].*', s): a, b, c = map(int, m.groups()); return [str(a - b * c)] if 0 <= a - b * c < b else []
    if not var and (m := re.fullmatch(r'([-(\d)]+?)\s*[□T\s]\s*([-(\d)]+)=(-?\d+)', s)): return [n for n, o in zip('+-×÷', '+-*/') if value(m[1] + o + m[2]) == int(m[3])]
    s = re.sub(r'(?<=\d)x', '*x', re.sub(r'(?<=[\dx)])x(?=[\d(])', '*', s)).replace('x', '□') if var else re.sub('=[0D□]?$', '=□', s).replace('x', '*')
    if s.count('□') != 1 or s.startswith('□=') or not re.fullmatch(r'[-\d+*/()□]+=[-\d+*/()□]+', s): return []
    parts = [(t, '(-' + t[1:]) if len(t) > 1 else (t, '/') if t in '+-' and '/' not in s and i and s[i - 1] in '0123456789)□' else (t,) for i, t in ((m.start(), m[0]) for m in re.finditer(r'\(\d+\)|.', s))]; out = []
    for c in itertools.islice(itertools.product(*parts), 64):
        l, r = ''.join(c).split('=')
        fits = [v for v in ([value(l)] if r == '□' else filter(lambda v: same(value(l.replace('□', f'({v})')), value(r)), range(-99, 100))) if v is not None and v == int(v)]
        if len(fits) == 1: out.append(str(int(fits[0])))
    return list(dict.fromkeys(out))
