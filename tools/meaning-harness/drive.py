"""Drive the meaning-check harness in headless Chromium.

Run from the package root:  python3 tools/meaning-harness/drive.py [outdir]
Serves the harness with the package's own JS and CSS, then checks rules,
the stand-in model, the self-check failure path, the download flow and
keyboard navigation. Screenshots go to outdir (default meaning-shots in the temp folder).
"""
import http.server, os, shutil, socketserver, sys, tempfile, threading
from playwright.sync_api import sync_playwright

pkg = os.path.abspath(os.path.dirname(__file__) + '/../..')
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), 'meaning-shots')
os.makedirs(out, exist_ok=True)
serve = tempfile.mkdtemp()
here = os.path.join(pkg, 'tools', 'meaning-harness')
shutil.copy(os.path.join(here, 'index.html'), serve)
for d in ('stub', 'stub-bad'):
    shutil.copytree(os.path.join(here, d), os.path.join(serve, d))
lib = os.path.join(pkg, 'inst', 'htmlwidgets', 'lib', 'worddiff')
try:
    os.symlink(lib, os.path.join(serve, 'lib'))
except OSError:  # Windows without symlink rights: copy instead
    shutil.copytree(lib, os.path.join(serve, 'lib'))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=serve, **k)
    def log_message(self, *a): pass
    def guess_type(self, path):
        return 'text/javascript' if path.endswith(('.js', '.mjs')) else super().guess_type(path)

httpd = socketserver.TCPServer(('127.0.0.1', 0), Quiet)
port = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{port}/index.html'

fails = []
def check(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond: fails.append(what)

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1280, 'height': 760})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

    # 1. rules first, then the stand-in model
    pg.goto(base + '?model=stub')
    n_rules = pg.evaluate("document.querySelectorAll('.wd-mb:not(.v-pending)').length")
    pending = pg.evaluate("document.querySelectorAll('.wd-mb.v-pending').length")
    check(n_rules >= 2, f'rule badges show at once ({n_rules})')
    check(pending >= 1, f'pending dots while the model loads ({pending})')
    pg.wait_for_function("window.handle.state.mean.items.every(function (i) { return i.model; })", timeout=10000)
    pg.wait_for_timeout(400)
    st = pg.evaluate("""(() => { var M = window.handle.state.mean;
      return { items: M.items.map(i => [i.b.clean, i.rules.verdict, i.model && i.model.verdict, i.verdict]),
               toCheck: M.toCheck.length,
               count: (document.querySelector('.wd-mcount') || {}).textContent,
               badges: [].map.call(document.querySelectorAll('.wd-mb'), b => b.className.replace('wd-mb ', '')) }; })()""")
    for it in st['items']: print('     ', it)
    verdicts = {i[0]: i[3] for i in st['items']}
    check(len(st['items']) == 6, 'six changed sentences paired; the code chunk is skipped')
    check(verdicts.get('Rents fell after the cap.') == 'flip', 'negation removed reads as a flip')
    check(verdicts.get('Turnover climbed in most districts.') == 'same', 'the model reads a paraphrase as the same')
    check(verdicts.get('The policy may have reduced displacement.') == 'weaker', 'hedge added reads as weaker')
    check(verdicts.get('Survey responses were overwhelmingly favourable and unanimous.') == 'stronger', 'one-way implication reads as stronger')
    check(verdicts.get('Landlords ignored the rules.') == 'flip', 'model contradiction reads as a flip')
    check(verdicts.get('The sample had 1,042 households from 12 districts.') == 'numbers', 'changed number is flagged')
    check(st['toCheck'] == 5 and st['count'] == '5', f"toolbar count shows 5 ({st['count']})")
    check(len(st['badges']) == 4, f"four badges: sentences on one line share a badge ({len(st['badges'])})")
    check(pg.evaluate("document.querySelectorAll('.mt').length") >= 3, 'trigger words are marked in the text')
    check(pg.evaluate("document.querySelectorAll('.wd-rmark.is-mean').length") == 5, 'five meaning marks on the ruler')
    pg.screenshot(path=f'{out}/1-split-light.png')

    # 2. keyboard: m opens the first check, m again moves on, Esc closes
    pg.click('.wd-hcell')
    pg.keyboard.press('m')
    pg.wait_for_selector('.wd-mpop')
    t1 = pg.inner_text('.wd-mpop .wd-mitem.is-focus')
    check('1 of 5' in t1 and 'Negation' in t1, 'm opens check 1 of 5 with its rule')
    check(pg.evaluate("document.querySelectorAll('.mz.on').length") >= 2, 'the sentence under review is underlined on both sides')
    pg.wait_for_timeout(500)
    pg.screenshot(path=f'{out}/2-popover.png')
    pg.keyboard.press('m')
    pg.wait_for_timeout(200)
    t2 = pg.inner_text('.wd-mpop .wd-mitem.is-focus')
    check('2 of 5' in t2, 'm again moves to check 2')
    pg.keyboard.press('Shift+M')
    pg.wait_for_timeout(200)
    check('1 of 5' in pg.inner_text('.wd-mpop .wd-mitem.is-focus'), 'M moves back')
    pg.keyboard.press('Escape')
    check(pg.query_selector('.wd-mpop') is None, 'Esc closes the popover')
    pg.click('.wd-mslot[data-mk="1:6"] .wd-mb')
    check('Same meaning' in pg.inner_text('.wd-mpop'), 'a shared badge lists every sentence on its line')
    pg.keyboard.press('Escape')

    # 3. the panel lists the checks and the model's state
    pg.click('[data-act="meaning"].wd-btn')
    panel = pg.inner_text('.wd-mpanel')
    check(panel.count('line ') == 5, 'panel lists five checks')
    check('Model on: read 6 sentence pairs' in panel, 'panel reports the model read 6 pairs')
    pg.screenshot(path=f'{out}/3-panel.png')
    pg.click('.wd-mlist li:nth-child(4) button')
    pg.wait_for_selector('.wd-mpop')
    check('4 of 5' in pg.inner_text('.wd-mpop .wd-mitem.is-focus'), 'clicking a listed check jumps to it')
    pg.keyboard.press('Escape')

    # 4. turning the model off falls back to rules
    pg.click('[data-act="meaning"].wd-btn'); pg.click('[data-act="mdl-off"]')
    pg.wait_for_timeout(100)
    check(pg.evaluate("window.handle.state.mean.toCheck.length") == 3, 'model off: three rule checks remain')
    pg.click('[data-act="mdl-on"]')
    pg.wait_for_timeout(400)
    check(pg.evaluate("window.handle.state.mean.toCheck.length") == 5, 'model back on: cached readings return at once')
    pg.keyboard.press('Escape')

    # 5. dark theme, unified and track views
    pg.goto(base + '?model=stub&theme=dark')
    pg.wait_for_function("window.handle.state.mean.items.every(function (i) { return i.model; })", timeout=10000)
    pg.wait_for_timeout(400)
    pg.click('.wd-hcell'); pg.keyboard.press('m'); pg.wait_for_selector('.wd-mpop'); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{out}/4-dark.png')
    pg.goto(base + '?model=stub&view=unified')
    pg.wait_for_function("window.handle.state.mean.items.every(function (i) { return i.model; })", timeout=10000)
    pg.wait_for_timeout(400)
    check(pg.evaluate("document.querySelectorAll('.wd-mb').length") == 4, 'badges in the unified view')
    pg.screenshot(path=f'{out}/5-unified.png')
    pg.goto(base + '?model=stub&view=track')
    pg.wait_for_function("window.handle.state.mean.items.every(function (i) { return i.model; })", timeout=10000)
    pg.wait_for_timeout(400)
    check(pg.evaluate("document.querySelectorAll('.wd-mb').length") == 4, 'badges in the track-changes view')
    pg.click('.wd-hcell'); pg.keyboard.press('m'); pg.wait_for_selector('.wd-mpop')
    check(True, 'popover opens in the track-changes view')

    # 6. a model that fails its self-check shows no readings
    pg.goto(base + '?model=stub-bad')
    pg.wait_for_function("window.handle.state.ctl && window.handle.state.ctl.state === 'failed'", timeout=10000)
    pg.wait_for_timeout(400)
    check(pg.evaluate("window.handle.state.mean.toCheck.length") == 3, 'failed self-check: rules only')
    check(pg.evaluate("document.querySelectorAll('.wd-mb.v-pending').length") == 0, 'no pending dots left behind')
    pg.click('[data-act="meaning"].wd-btn')
    check('did not pass its self-check' in pg.inner_text('.wd-mpanel'), 'panel explains the failed self-check')

    # 7. a saved page or knitted document: rules only
    pg.goto(base + '?model=none')
    pg.wait_for_timeout(200)
    check(pg.evaluate("window.handle.state.mean.toCheck.length") == 3, 'no model: three rule checks')
    pg.click('[data-act="meaning"].wd-btn')
    check('only the rules run' in pg.inner_text('.wd-mpanel'), 'panel says only the rules run here')

    # 8. the download flow in the gadget
    pg.goto(base + '?model=absent&shiny=1')
    pg.click('[data-act="meaning"].wd-btn')
    check(pg.query_selector('[data-act="mdl-download"]') is not None, 'panel offers the download')
    pg.screenshot(path=f'{out}/6-download.png')
    pg.click('[data-act="mdl-download"]')
    check('Downloading the model' in pg.inner_text('.wd-mpanel'), 'panel shows the download in progress')
    check(pg.evaluate("window.__emits.some(function (e) { return e[0] === 'meaning_download'; })"), 'the widget asks R to download')
    pg.evaluate("window.handle.meaningStatus({ status: 'failed', message: 'could not reach huggingface.co' })")
    check('could not reach huggingface.co' in pg.inner_text('.wd-mpanel'), 'a failed download is reported')
    pg.evaluate("window.handle.meaningStatus({ status: 'ready' })")
    pg.wait_for_function("window.handle.state.mean.items.every(function (i) { return i.model; })", timeout=10000)
    pg.wait_for_timeout(400)
    check(pg.evaluate("window.handle.state.mean.toCheck.length") == 5, 'after download the model runs')

    # 9. a plain R script: comments only
    check(not errors, 'no console errors' + ('' if not errors else ': ' + '; '.join(errors[:3])))
    b.close()

httpd.shutdown()
print('\n' + ('all checks passed' if not fails else f'{len(fails)} failed'))
sys.exit(1 if fails else 0)
