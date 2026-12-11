"""E2E test stránky s falešným Google Drive/Kalendářem (sdíleným mezi dvěma "zařízeními")."""
import json, re, sys, time, threading, subprocess, urllib.parse, datetime
from playwright.sync_api import sync_playwright

APP = sys.argv[1]
OUT = sys.argv[2]

# ---------------- falešný backend ----------------
lock = threading.RLock()
files = {}
log = []  # fileId pro každou změnu
counter = [0]
calls = {"saveText": 0}
cal_created = []

def now_iso():
    counter[0] += 1
    t = datetime.datetime(2026, 12, 9, 12, 0, 0) + datetime.timedelta(seconds=counter[0])
    return t.strftime('%Y-%m-%dT%H:%M:%S.000Z')

def new_id():
    return 'id%d' % (len(files) + 1)

def touch(fid):
    files[fid]['modifiedTime'] = now_iso()
    log.append(fid)

def meta(f):
    m = {k: v for k, v in f.items() if k != 'content'}
    m['webViewLink'] = 'https://drive.google.com/file/d/%s/view' % f['id']
    m['size'] = str(len(f.get('content', b'')))
    return m

def create(name, mime, parents, content=b''):
    fid = new_id()
    files[fid] = {'id': fid, 'name': name, 'mimeType': mime, 'parents': parents or ['root'], 'trashed': False, 'content': content}
    touch(fid)
    return files[fid]

def match_q(f, q):
    for part in q.split(' and '):
        part = part.strip()
        m = re.match(r"name='((?:\\.|[^'])*)'", part)
        if m and f['name'] != m.group(1).replace("\\'", "'").replace('\\\\', '\\'):
            return False
        m = re.match(r"mimeType='(.*)'", part)
        if m and f['mimeType'] != m.group(1):
            return False
        if part == 'trashed=false' and f['trashed']:
            return False
        m = re.match(r"'(.*)' in parents", part)
        if m and m.group(1) not in f['parents']:
            return False
    return True

def parse_multipart(body: bytes, ctype: str):
    boundary = ctype.split('boundary=')[1].encode()
    parts = body.split(b'--' + boundary)
    md = None; content = b''
    for p in parts:
        if b'\r\n\r\n' not in p:
            continue
        head, data = p.split(b'\r\n\r\n', 1)
        data = data[:-2] if data.endswith(b'\r\n') else data
        if b'application/json' in head and md is None:
            md = json.loads(data.decode())
        else:
            content = data
    return md, content

def handle(route, request):
    url = urllib.parse.urlparse(request.url)
    qs = urllib.parse.parse_qs(url.query)
    path = url.path
    method = request.method
    def ok(obj, status=200):
        route.fulfill(status=status, content_type='application/json', body=json.dumps(obj))
    with lock:
        if 'calendar/v3' in path and method == 'POST':
            ev = json.loads(request.post_data)
            ev['htmlLink'] = 'https://calendar.google.com/new'
            cal_created.append(ev)
            return ok(ev)
        if 'calendar/v3' in path:
            return ok({'items': cal_created + [
                {'summary': 'Maturita – ústní', 'start': {'date': TOMORROW}, 'htmlLink': 'https://calendar.google.com/x'},
                {'summary': 'Brigáda', 'start': {'dateTime': IN5 + 'T09:00:00+01:00'}, 'htmlLink': 'https://calendar.google.com/y'},
            ]})
        if path == '/gmail/v1/users/me/messages':
            labels = sorted(qs.get('labelIds', []))
            n = int(qs.get('maxResults', ['100'])[0])
            if labels == ['INBOX']:
                ids = ['m%d' % i for i in range(1, 80)][:n]
            elif labels == ['INBOX', 'UNREAD']:
                ids = ['m2', 'm5', 'm9', 'm70']
            else:
                ids = ['m5', 'm70']
            return ok({'messages': [{'id': i} for i in ids]})
        if path.startswith('/gmail/v1/users/me/labels/'):
            return ok({'id': path.rsplit('/', 1)[1], 'messagesUnread': 7 if path.endswith('INBOX') else 2})
        if path == '/drive/v3/changes/startPageToken':
            return ok({'startPageToken': str(len(log))})
        if path == '/drive/v3/changes':
            start = int(qs['pageToken'][0])
            ch = []
            for fid in dict.fromkeys(log[start:]):
                f = files[fid]
                m = meta(f)
                ch.append({'fileId': fid, 'removed': False, 'file': m})
            return ok({'changes': ch, 'newStartPageToken': str(len(log))})
        if path == '/drive/v3/files' and method == 'GET':
            q = qs.get('q', [''])[0]
            res = [meta(f) for f in files.values() if match_q(f, q)]
            res.sort(key=lambda f: f['modifiedTime'], reverse=True)
            return ok({'files': res})
        if path == '/drive/v3/files' and method == 'POST':
            b = json.loads(request.post_data)
            return ok(meta(create(b['name'], b['mimeType'], b.get('parents'))))
        if path == '/upload/drive/v3/files' and method == 'POST':
            md, content = parse_multipart(request.post_data_buffer, request.headers['content-type'])
            return ok(meta(create(md['name'], md.get('mimeType', 'application/octet-stream'), md.get('parents'), content)))
        m = re.match(r'^/upload/drive/v3/files/([^/]+)$', path)
        if m and method == 'PATCH':
            f = files[m.group(1)]
            f['content'] = request.post_data_buffer
            touch(f['id'])
            calls['saveText'] += 1
            return ok({'modifiedTime': f['modifiedTime']})
        m = re.match(r'^/drive/v3/files/([^/]+)$', path)
        if m:
            fid = m.group(1)
            if fid not in files:
                return ok({'error': {'message': 'File not found'}}, 404)
            f = files[fid]
            if method == 'PATCH':
                b = json.loads(request.post_data)
                f.update({k: v for k, v in b.items() if k in ('name', 'trashed')})
                touch(fid)
                return ok(meta(f))
            if qs.get('alt') == ['media']:
                return route.fulfill(status=200, content_type='text/plain', body=f['content'])
            return ok(meta(f))
    route.fulfill(status=500, body='nečekaný požadavek ' + request.url)

def remote_edit(fid, text):
    with lock:
        files[fid]['content'] = text.encode()
        touch(fid)

def find(name):
    return next(f for f in files.values() if f['name'] == name and not f['trashed'])

# data kalendáře podle dnešního data (Praha), ať test funguje kdykoli
_today = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=1))).date()
TODAY = _today.isoformat()
TOMORROW = (_today + datetime.timedelta(days=1)).isoformat()
IN5 = (_today + datetime.timedelta(days=5)).isoformat()

# ---------------- test ----------------
results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (('  -- ' + str(detail)) if not cond and detail else ''), flush=True)

SCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/gmail.metadata'
TOKEN_INIT = """
localStorage.setItem('poznamky.token', JSON.stringify({token:'FAKE', expiresAt: Date.now() + %d, scope: '""" + SCOPE + """'}));
localStorage.setItem('poznamky.wasSignedIn','1');
"""
RECENT = """
if (!sessionStorage.getItem('recentSet')) { sessionStorage.setItem('recentSet','1');
  localStorage.setItem('poznamky.lastActive', String(Date.now())); localStorage.setItem('poznamky.lastView','notes'); }
"""

WEATHER = {'daily': {'time': ['2026-12-09', '2026-12-10', '2026-12-11'], 'weather_code': [71, 75, 3],
    'temperature_2m_max': [1.2, -0.4, 2], 'temperature_2m_min': [-3.1, -5, -2], 'snowfall_sum': [1, 9.5, 0],
    'precipitation_sum': [1, 7, 0], 'wind_gusts_10m_max': [30, 72, 20]}}

def weather(route, request):
    route.fulfill(status=200, content_type='application/json', body=json.dumps(WEATHER))

CRYPTO = {'bitcoin': {'usd': 97123.4, 'usd_24h_change': 2.51}, 'ethereum': {'usd': 3500.5, 'usd_24h_change': -1.2},
          'solana': {'usd': 210.3, 'usd_24h_change': 0.01}}

def crypto(route, request):
    if '/market_chart' in request.url:
        coin = request.url.split('/coins/')[1].split('/')[0]
        base = {'bitcoin': 90000, 'ethereum': 3000, 'solana': 180}[coin]
        t0 = 1_757_000_000_000
        prices = [[t0 + i * 86400000, base * (1 + 0.15 * __import__('math').sin(i / 9) + i * 0.002)] for i in range(91)]
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'prices': prices}))
    route.fulfill(status=200, content_type='application/json', body=json.dumps(CRYPTO))

NEWS = {'news': [
    {'story': '<!--Dec 10--> A <b>first</b> news item.', 'links': [{'content_urls': {'desktop': {'page': 'https://en.wikipedia.org/wiki/A'}}}]},
    {'story': 'Second news item.', 'links': []},
    {'story': 'Third news item.', 'links': []},
]}

def wiki(route, request):
    if request.url.startswith('https://cs.'):
        # česká Wikipedie feed má, ale bez rubriky „news“
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'mostread': {}}))
    route.fulfill(status=200, content_type='application/json', body=json.dumps(NEWS))

def add_routes(ctx):
    ctx.route(re.compile(r'https://(www|gmail)\.googleapis\.com/.*'), handle)
    ctx.route(re.compile(r'https://api\.open-meteo\.com/.*'), weather)
    ctx.route(re.compile(r'https://api\.coingecko\.com/.*'), crypto)
    ctx.route(re.compile(r'https://(cs|en)\.wikipedia\.org/.*'), wiki)

IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

def new_device(browser, ua=None, viewport=None, ttl_ms=3600_000, home=False):
    ctx = browser.new_context(bypass_csp=True, user_agent=ua, viewport=viewport or {'width': 1280, 'height': 800}, service_workers='block')
    add_routes(ctx)
    ctx.add_init_script(TOKEN_INIT % ttl_ms + ('' if home else RECENT))
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.goto(APP)
    return ctx, page, errors

def note_text(page):
    return page.input_value('#note-text')

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

    # --- zařízení A: start ---
    ctxA, A, errA = new_device(browser, home=True)
    A.wait_for_selector('#folder-list li')
    A.wait_for_function("document.querySelector('#sync').dataset.state === 'ok'")
    folders = A.locator('#folder-list li .name').all_inner_texts()
    check('vytvoří složky Obecné + Výplatní pásky (pásky poslední)', folders == ['Obecné', 'Výplatní pásky'], folders)
    A.wait_for_function("document.querySelector('#cal-list').textContent.includes('zítra')")
    check('kalendář ukazuje akce', 'zítra, celý den' in A.inner_text('#cal-list'), A.inner_text('#cal-list'))

    # ---------- Domů ----------
    check('poprvé se otevře Domů', A.get_attribute('#layout', 'data-view') == 'home')
    check('uvítání má pozdrav a datum', A.inner_text('#welcome-title').startswith('Dobr') and len(A.inner_text('#welcome-date')) > 5)
    check('hodiny běží', re.match(r'^\d{1,2}:\d{2}$', A.inner_text('#clock')) is not None, A.inner_text('#clock'))
    A.wait_for_function("document.querySelectorAll('#crypto-list li .sym').length === 3")
    tick = A.inner_text('#crypto-list')
    check('krypto: BTC cena a změna', '$97,123' in tick and '+2,5 %' in tick, tick)
    check('odkazy na akcie a krypto', A.locator('#stock-links a').count() >= 2 and A.locator('#crypto-links a').count() >= 2)
    A.wait_for_function("document.querySelector('#weather-line').textContent.includes('Praha')")
    check('počasí: Praha dnes', 'Praha dnes: sněžení, -3 až 1 °C' in A.inner_text('#weather-line'), A.inner_text('#weather-line'))
    check('varování: sněhová bouře zítra', 'Zítra: sněhová bouře' in A.inner_text('#weather-alerts'), A.inner_text('#weather-alerts'))
    check('zajímavost dne', len(A.inner_text('#fact')) > 10)
    A.wait_for_function("document.querySelector('#mail-text').textContent.startsWith('Máte')")
    check('maily z posledních 50', A.inner_text('#mail-text') == 'Máte 3 nové nepřečtené maily, důležitý je 1.', A.inner_text('#mail-text'))
    check('maily: velké číslo', A.inner_text('#mail-num') == '3')

    # novinka z Wikipedie (cs nemá -> en)
    A.wait_for_function("document.querySelector('#headline-text').textContent.includes('news item')")
    ht = A.inner_text('#headline-text')
    check('novinka se vypíše (bez HTML)', ht in ('A first news item.', 'Second news item.', 'Third news item.') and '<' not in ht, ht)
    check('novinka: zdroj anglická Wikipedie', 'anglicky' in A.inner_text('#headline-src'))

    # graf BTC za 3 měsíce
    A.locator('#crypto-list li.clickable').first.click()
    A.wait_for_selector('#dlg-chart[open] .chart-svg path')
    check('graf: otevře se s čarou', A.locator('#chart-box .chart-svg path').count() == 2)
    check('graf: cena a změna', A.inner_text('#chart-price').startswith('$') and '%' in A.inner_text('#chart-chg'))
    box = A.locator('#chart-box .chart-svg').bounding_box()
    A.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    check('graf: ukazatel při najetí', A.is_visible('.chart-tip') and '$' in A.inner_text('.chart-tip'))
    A.screenshot(path=OUT + '/chart.png')
    A.locator('#chart-tabs button', has_text='ETH').click()
    A.wait_for_function("document.querySelector('#chart-price').textContent.startsWith('$3')")
    check('graf: přepnutí na ETH', True)
    A.keyboard.press('Escape')
    A.wait_for_selector('#dlg-chart', state='hidden')
    check('měsíční kalendář: 7 sloupců + dny', A.locator('#cal-grid .cal-cell').count() in (35, 42))
    check('měsíc v nadpisu', re.search(r'[a-zá-ž]+ \d{4}', A.inner_text('#cal-title').lower()) is not None, A.inner_text('#cal-title'))

    # úkoly
    A.fill('#todo-input', 'Koupit pájku')
    A.press('#todo-input', 'Enter')
    A.fill('#todo-input', 'Naučit se Kirchhoffovy zákony')
    A.press('#todo-input', 'Enter')
    A.wait_for_function("document.querySelectorAll('#todo-list .todo').length === 2")
    A.wait_for_timeout(2000)
    tf = find('Úkoly.json')
    saved = json.loads(tf['content'].decode())
    check('úkoly uložené na Drive', sorted(t['text'] for t in saved) == ['Koupit pájku', 'Naučit se Kirchhoffovy zákony'], saved)
    first = A.locator('#todo-list .todo').filter(has_text='Koupit pájku')
    first.locator('.color-dot').click()
    A.locator('#todo-list .palette .swatch').nth(4).click()  # 4. barva (oranžová)
    first = A.locator('#todo-list .todo').filter(has_text='Koupit pájku')
    check('barva úkolu nastavená', first.evaluate("e => e.style.getPropertyValue('--c')") == '#f59e0b')
    first.locator('input[type=checkbox]').check()
    A.wait_for_selector('#todo-list .todo.done:has-text("Koupit pájku")')
    check('splněný úkol přeškrtnutý dole', A.locator('#todo-list > li').last.inner_text().strip().startswith('Koupit') and 'hotovo (1)' in A.inner_text('#todo-list').lower())
    A.wait_for_timeout(2000)
    saved = {t['text']: t for t in json.loads(find('Úkoly.json')['content'].decode())}
    check('splnění + barva uložené', saved['Koupit pájku']['done'] is True and saved['Koupit pájku']['color'] == '#f59e0b', saved)

    # termíny, filtry, štítky (varianta A)
    A.fill('#todo-input', 'Odevzdat protokol')
    A.fill('#todo-due', TODAY)
    A.press('#todo-input', 'Enter')
    item = A.locator('#todo-list .todo').filter(has_text='Odevzdat protokol')
    item.wait_for()
    check('úkol s termínem dnes', item.locator('.due.today').inner_text().endswith('dnes'))
    check('ukazatel průběhu', A.inner_text('#todo-prog') == '1/3 hotovo', A.inner_text('#todo-prog'))
    A.click('#todo-filters .fchip[data-f="today"]')
    names = A.locator('#todo-list .todo .todo-text').all_inner_texts()
    check('filtr Dnes', names == ['Odevzdat protokol'], names)
    A.click('#todo-filters .fchip[data-f="done"]')
    check('filtr Hotové', A.locator('#todo-list .todo .todo-text').all_inner_texts() == ['Koupit pájku'])
    A.click('#todo-filters .fchip[data-f="all"]')
    pk = A.locator('#todo-list .todo').filter(has_text='Koupit pájku')
    if not pk.locator('.todo-panel').count():
        pk.locator('.color-dot').click()
    pk.locator('.panel-input').first.fill('škola')
    pk.locator('.panel-input').first.press('Tab')
    A.wait_for_selector('#todo-list .todo .tag:has-text("škola")')
    check('štítek pojmenovaný', A.locator('#todo-list .tag').first.inner_text() == 'škola')
    A.wait_for_timeout(1500)
    saved = json.loads(find('Úkoly.json')['content'].decode())
    tagsItem = [t for t in saved if t['id'] == '__tags__']
    check('štítky a termín uložené na Drive', tagsItem and tagsItem[0]['tags'].get('#f59e0b') == 'škola'
          and any(t.get('due') == TODAY for t in saved), saved)
    A.locator('#todo-list .todo').filter(has_text='Koupit pájku').locator('.todo-panel .btn', has_text='Hotovo').click()

    # přidání akce
    A.locator(f'#cal-grid .cal-cell[aria-label="{TODAY}"]').click()
    A.click('#cal-add')
    A.fill('#ev-title', 'Vánoční večírek')
    A.fill('#ev-from', '18:00')
    A.fill('#ev-to', '22:00')
    A.locator('#dlg-event button[value=ok]').click()
    A.wait_for_function("document.querySelector('#cal-day').textContent.includes('Vánoční večírek')", timeout=8000)
    check('akce poslaná do Google Kalendáře', cal_created and cal_created[0]['start'] == {'dateTime': TODAY + 'T18:00:00', 'timeZone': 'Europe/Prague'}, cal_created)
    check('akce vidět v kalendáři u dne', A.locator(f'#cal-grid .cal-cell[aria-label="{TODAY}"] .dots i').count() >= 1)
    A.screenshot(path=OUT + '/home-desktop.png', full_page=True)

    # přechod do složky
    A.click('#folder-list li:has-text("Obecné")')
    A.wait_for_selector('#col-notes', state='visible')

    # nová poznámka
    A.click('#btn-new-note')
    A.fill('#dlg-input', 'Elektro/zapojení')
    A.click('#dlg-ok')
    A.wait_for_selector('#editor:not([hidden])')
    A.wait_for_function("!document.querySelector('#note-text').disabled")
    A.type('#note-text', 'Ohmův zákon: U = R * I')
    A.wait_for_function("document.querySelector('#sync').dataset.state === 'ok'", timeout=6000)
    nf = find('Elektro-zapojení.txt')
    check('poznámka uložená na Drive (název očištěný)', nf['content'].decode() == 'Ohmův zákon: U = R * I', nf['content'])
    A.screenshot(path=OUT + '/desktop.png')

    # --- zařízení B ---
    ctxB, B, errB = new_device(browser)
    B.wait_for_selector('#note-list li .name')
    B.click('#note-list li:has-text("Elektro-zapojení")')
    B.wait_for_function("document.querySelector('#note-text').value.includes('Ohmův')")
    check('B vidí poznámku z A', 'Ohmův' in note_text(B))

    B.click('#nav-home')
    B.wait_for_function("document.querySelectorAll('#todo-list .todo').length === 3", timeout=8000)
    check('B vidí úkoly z A', 'Koupit pájku' in B.inner_text('#todo-list'))
    B.fill('#todo-input', 'Úkol z B')
    B.press('#todo-input', 'Enter')
    A.click('#nav-home')
    A.wait_for_function("document.querySelector('#todo-list').textContent.includes('Úkol z B')", timeout=8000)
    check('úkol z B se objeví na A', True)
    B.click('#folder-list li:has-text("Obecné")')
    A.click('#folder-list li:has-text("Obecné")')
    B.click('#note-list li:has-text("Elektro-zapojení")')
    B.wait_for_function("document.querySelector('#note-text').value.includes('Ohmův')")
    A.click('#note-list li:has-text("Elektro-zapojení")')
    A.wait_for_function("document.querySelector('#note-text').value.includes('Ohmův')")

    # A píše dál -> B se aktualizuje do pár vteřin
    t0 = time.time()
    A.type('#note-text', '\nP = U * I')
    B.wait_for_function("document.querySelector('#note-text').value.includes('P = U * I')", timeout=8000)
    dt = time.time() - t0
    check('živá synchronizace A -> B do 6 s (%.1f s)' % dt, dt < 6)

    # --- konflikt: B píše, mezitím jiné zařízení změní poznámku ---
    B.click('#note-text')
    B.keyboard.press('End')
    B.keyboard.type(' (B)')
    remote_edit(nf['id'], 'ZMĚNA Z TŘETÍHO ZAŘÍZENÍ')
    B.wait_for_selector('#conflict:not([hidden])', timeout=8000)
    check('konflikt se ukáže a nic se nepřepsalo', find('Elektro-zapojení.txt')['content'].decode() == 'ZMĚNA Z TŘETÍHO ZAŘÍZENÍ')
    B.click('#btn-keep-mine')
    B.wait_for_selector('#conflict', state='hidden')
    B.wait_for_function("document.querySelector('#sync').dataset.state === 'ok'", timeout=6000)
    copy = [f for f in files.values() if 'kopie z jiného zařízení' in f['name']]
    check('„Nechat moji“: moje verze uložená', find('Elektro-zapojení.txt')['content'].decode().endswith('(B)'))
    check('„Nechat moji“: cizí verze uložená jako kopie', copy and copy[0]['content'].decode() == 'ZMĚNA Z TŘETÍHO ZAŘÍZENÍ')

    # --- soubory ---
    A.set_input_files('#file-input', files=[{'name': 'datasheet.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 test'}])
    A.wait_for_selector('#note-list li:has-text("datasheet.pdf")', timeout=8000)
    check('PDF nahrané', any(f['name'] == 'datasheet.pdf' for f in files.values()))
    A.set_input_files('#file-input', files=['/tmp/velky.zip'])
    A.wait_for_selector('#toast:not([hidden])')
    check('soubor nad 50 MB odmítnut', '50 MB' in A.inner_text('#toast') and not any(f['name'] == 'velky.zip' for f in files.values()))
    B.wait_for_selector('#note-list li:has-text("datasheet.pdf")', timeout=8000)
    check('B uvidí nahraný soubor', True)

    # výplatní pásky
    A.click('#folder-list li:has-text("Výplatní pásky")')
    A.wait_for_selector('#payslip-inline:not([hidden])')
    check('ve složce pásek je tlačítko Výplatní lístek (desktop)', A.is_visible('#payslip-inline'))

    check('A bez chyb v konzoli', not errA, errA)
    check('B bez chyb v konzoli', not errB, errB)
    ctxB.close()

    # --- iPhone ---
    ctxH, Hm, errH = new_device(browser, ua=IPHONE_UA, viewport={'width': 390, 'height': 844}, home=True)
    Hm.wait_for_function("document.querySelector('#mail-text').textContent.startsWith('Máte')")
    check('iPhone: Domů vidět', Hm.is_visible('#col-home') and not Hm.is_visible('#folder-list'))
    Hm.screenshot(path=OUT + '/iphone-home.png', full_page=True)
    check('iPhone Domů bez chyb', not errH, errH)
    ctxH.close()

    ctxI, I, errI = new_device(browser, ua=IPHONE_UA, viewport={'width': 390, 'height': 844})
    I.wait_for_selector('#folder-list li', state='attached')
    I.wait_for_function("document.querySelector('#sync').dataset.state === 'ok'")
    I.click('#btn-back') if I.is_visible('#btn-back') and not I.is_visible('#folder-list') else None
    check('iPhone: vidím složky', I.is_visible('#folder-list'))
    check('iPhone: tlačítko Výplatní lístek', I.is_visible('.tools .js-payslip-app'))
    check('iPhone: PairDrop odkaz', I.get_attribute('.tools .js-pairdrop', 'href') == 'https://pairdrop.net')
    I.screenshot(path=OUT + '/iphone-folders.png')
    I.click('#folder-list li:has-text("Obecné")')
    I.wait_for_selector('#note-list li:has-text("Elektro-zapojení")')
    I.screenshot(path=OUT + '/iphone-notes.png')
    I.click('#note-list li:has-text("Elektro-zapojení")')
    I.wait_for_function("document.querySelector('#note-text').value.length > 0")
    check('iPhone: editor zobrazený', I.is_visible('#note-text') and not I.is_visible('#folder-list'))
    I.screenshot(path=OUT + '/iphone-editor.png')
    I.click('#btn-back')
    check('iPhone: Zpět vede na seznam', I.is_visible('#note-list'))
    check('iPhone bez chyb', not errI, errI)
    ctxI.close()

    # --- Android ---
    ctxD, D, errD = new_device(browser, ua=ANDROID_UA, viewport={'width': 412, 'height': 915})
    D.wait_for_selector('#folder-list li', state='attached')
    D.click('#btn-back') if D.is_visible('#btn-back') and not D.is_visible('#folder-list') else None
    check('Android: tlačítko Výplatní lístek skryté', not D.is_visible('.tools .js-payslip-app'))
    ctxD.close()

    # --- token bez Gmailu: nabídne povolení ---
    ctxG = browser.new_context(bypass_csp=True, service_workers='block')
    add_routes(ctxG)
    ctxG.add_init_script(TOKEN_INIT.replace(' https://www.googleapis.com/auth/gmail.metadata', '') % 3600_000)
    G = ctxG.new_page()
    G.goto(APP)
    G.wait_for_selector('#mail-grant:not([hidden])')
    check('bez oprávnění Gmailu: tlačítko Povolit', G.is_visible('#mail-grant'))
    ctxG.close()

    # --- vypršení přihlášení uprostřed psaní ---
    ctxE, E, errE = new_device(browser, ttl_ms=40_000)  # vyprší za 10 s (30 s rezerva)
    E.wait_for_selector('#note-list li:has-text("Elektro-zapojení")')
    E.click('#note-list li:has-text("Elektro-zapojení")')
    E.wait_for_function("document.querySelector('#note-text').value.length > 0")
    E.wait_for_selector('#banner:not([hidden])', timeout=15000)
    E.click('#note-text'); E.keyboard.press('End'); E.keyboard.type(' ROZEPSÁNO')
    E.wait_for_timeout(1500)
    draft = E.evaluate("JSON.parse(localStorage.getItem('poznamky.draft'))")
    check('po vypršení: banner Přihlásit znovu', E.is_visible('#banner-btn'))
    check('po vypršení: text uložený jako koncept v zařízení', draft and draft['text'].endswith('ROZEPSÁNO'), draft)
    ctxE.close()

    # --- návrat s konceptem -> uloží se ---
    ctxR = browser.new_context(bypass_csp=True, service_workers='block')
    add_routes(ctxR)
    ctxR.add_init_script((TOKEN_INIT % 3600_000) + "if(!sessionStorage.getItem('x')){sessionStorage.setItem('x',1);localStorage.setItem('poznamky.draft', %s);}" % json.dumps(json.dumps(draft)))
    R = ctxR.new_page()
    R.goto(APP)
    R.wait_for_function("document.querySelector('#note-text') && document.querySelector('#note-text').value.endsWith('ROZEPSÁNO')", timeout=10000)
    R.wait_for_function("document.querySelector('#sync').dataset.state === 'ok'", timeout=8000)
    check('koncept po návratu uložen do poznámky', find('Elektro-zapojení.txt')['content'].decode().endswith('ROZEPSÁNO'))
    ctxR.close()

    # --- bezpečnostní hlavička (CSP) opravdu zapnutá: nic nesmí být zablokované ---
    ctxC = browser.new_context(service_workers='block', viewport={'width': 1280, 'height': 900})
    add_routes(ctxC)
    ctxC.add_init_script(TOKEN_INIT % 3600_000)
    C = ctxC.new_page()
    cerr = []
    C.on('console', lambda m: m.type == 'error' and cerr.append(m.text))
    C.on('pageerror', lambda e: cerr.append(str(e)))
    C.goto(APP)
    C.wait_for_selector('#crypto-list li .sym')
    C.wait_for_selector('#mail-num:text("3")')
    C.wait_for_selector('#headline-text:has-text("news item")')
    C.wait_for_selector('#weather-line:has-text("Praha")')
    C.wait_for_timeout(1500)
    C.screenshot(path=OUT + '/home-csp.png', full_page=True)
    check('se zapnutým CSP bez chyb a blokací', not cerr, cerr)
    ctxC.close()

    # --- přihlašovací obrazovka bez tokenu ---
    ctxL = browser.new_context(bypass_csp=True, service_workers='block')
    L = ctxL.new_page()
    L.goto(APP)
    L.wait_for_selector('#login:not([hidden])')
    check('bez přihlášení je vidět jen přihlašovací obrazovka', L.is_visible('#btn-login') and not L.is_visible('#app'))
    L.screenshot(path=OUT + '/login.png')
    with L.expect_request(re.compile(r'https://accounts\.google\.com/.*')) as req_info:
        L.route(re.compile(r'https://accounts\.google\.com/.*'), lambda r, q: r.fulfill(status=200, body='google'))
        L.click('#btn-login')
    u = urllib.parse.urlparse(req_info.value.url); q = urllib.parse.parse_qs(u.query)
    check('přihlášení vede na Google se správnými údaji',
          q['client_id'][0].startswith('192291295218-') and q['redirect_uri'][0] == APP and q['response_type'] == ['token'], q)
    ctxL.close()

    browser.close()

failed = [n for n, ok in results if not ok]
print('\n%d/%d prošlo' % (len(results) - len(failed), len(results)))
sys.exit(1 if failed else 0)
