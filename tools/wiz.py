"""單一入口：網頁工具箱與所有指令。

  python tools/wiz.py                      開網頁（模擬器、卡片與結晶、題庫、傷害試算、關卡紀錄），按 Ctrl+C 結束
  python tools/wiz.py quiz run 10 --at 0.5 自動答題（出現選項後 0.5 秒作答）      → tools/autoplay/quiz.py
  python tools/wiz.py stage act 關卡名 answer 1   記錄操作前後的敵人、精靈、領域、模式   → tools/autoplay/stage.py
  python tools/wiz.py check 關卡名          錄到的傷害跟模擬器逐下對照               → sim/tools/stage-check.js
  python tools/wiz.py sim 隊伍 關卡 任務 手順 --log   指令列模擬                       → sim/cli.js
  python tools/wiz.py box cards --acct test 讀卡片保管庫／禮物盒                      → tools/autoplay/box.py
  python tools/wiz.py update               更新題庫與卡片、技能資料（中文維基，約 15 分鐘）

各指令不加參數會印出自己的說明。quiz、stage、box 需要 BlueStacks 開著（adb）。"""
import functools, http.server, os, subprocess, sys, webbrowser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PY = lambda f: [[sys.executable, os.path.join(ROOT, 'tools', 'autoplay', f)]]
JS = lambda *f: [['node', os.path.join(ROOT, x)] for x in f]
COMMANDS = {'quiz': PY('quiz.py'), 'stage': PY('stage.py'), 'box': PY('box.py'), 'check': JS('sim/tools/stage-check.js'), 'sim': JS('sim/cli.js'),
            'update': JS('tools/autoplay/fetch-quiz.mjs', 'sim/tools/wiki-cards.js', 'sim/tools/wiki-snapshot.js')}

def web(port=8765):
    """Only this computer can open it: the folder also holds the account's own card lists (box/)."""
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    http.server.SimpleHTTPRequestHandler.extensions_map['.js'] = 'text/javascript'  # Windows may have it registered as text/plain
    http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
    url = f'http://127.0.0.1:{port}/sim/web/tools.html'
    with http.server.ThreadingHTTPServer(('127.0.0.1', port), handler) as s:
        print(url, flush=True)
        if '--no-open' not in sys.argv: webbrowser.open(url)
        try: s.serve_forever()
        except KeyboardInterrupt: pass

if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'web'
    if cmd in ('web', '--no-open'): web()
    elif cmd in COMMANDS and not (cmd == 'update' and sys.argv[2:]):  # update takes no arguments: --help must not start it
        for c in COMMANDS[cmd]:
            code = subprocess.run(c + sys.argv[2:], cwd=ROOT, env=dict(os.environ, PYTHONUTF8='1')).returncode
            if code: sys.exit(code)
    else: sys.stdout.reconfigure(encoding='utf-8'); sys.exit(print(__doc__) or 2)
