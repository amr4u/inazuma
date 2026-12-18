"""Local, synthetic Firefox acceptance. Run after npm run build:offline.

Uses Firefox's built-in Marionette protocol, a temporary profile, and the
unmodified WebExtension. No geckodriver, test-only extension hooks or keys.
"""
import argparse
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import threading
import time
import uuid
from contextlib import contextmanager, nullcontext
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
HOST = '127.0.0.1'


class Marionette:
    def __init__(self, channel):
        self.channel = channel
        self.stream = channel.makefile('rb')
        self.seq = 0
        assert self.read()['marionetteProtocol'] == 3
        session = self.call('WebDriver:NewSession', capabilities={'alwaysMatch': {}})
        print('Firefox', session['capabilities']['browserVersion'])

    def read(self):
        size = b''
        while True:
            b = self.stream.read(1)
            if b == b':':
                return json.loads(self.stream.read(int(size)))
            if not b.isdigit():
                raise EOFError('Marionette connection ended')
            size += b

    def call(self, command, **args):
        self.seq += 1
        data = json.dumps([0, self.seq, command, args]).encode()
        self.channel.sendall(str(len(data)).encode() + b':' + data)
        kind, seq, error, result = self.read()
        assert (kind, seq) == (1, self.seq)
        if error:
            raise RuntimeError((command, error['error'], error['message']))
        return result

    def js(self, script, *args):
        return self.call('WebDriver:ExecuteScript', script=script, args=args,
                         sandbox=None, newSandbox=True)['value']

    def until(self, condition):
        end = time.monotonic() + 20
        while time.monotonic() < end:
            if self.js('return ' + condition):
                return
            time.sleep(.05)
        raise AssertionError((condition, self.js("return document.querySelector('#message')?.textContent")))

    def switch(self, handle):
        self.call('WebDriver:SwitchToWindow', handle=handle)

    def navigate(self, url):
        self.call('WebDriver:Navigate', url=url)


@contextmanager
def firefox(build, *, trusted_ca=None, isolated_profile=None, download_dir=None):
    (ROOT / '.test-dist').mkdir(exist_ok=True)
    profile_dir = (tempfile.TemporaryDirectory(dir=ROOT / '.test-dist')
                   if isolated_profile is None else nullcontext(str(isolated_profile)))
    with profile_dir as temp:
        profile = Path(temp)
        if trusted_ca is not None:
            db = 'sql:' + temp
            subprocess.run(['certutil','-N','-d',db,'--empty-password'], check=True)
            subprocess.run(['certutil','-A','-d',db,'-n','P004 localhost','-t','C,,','-i',str(trusted_ca)], check=True)
        addon = profile / 'test.xpi'
        manifest = json.loads((build / 'manifest.json').read_text())
        addon_id = manifest['browser_specific_settings']['gecko']['id']
        candidate = os.environ.get('P004_TEST_XPI')
        if candidate:
            # Install the exact handoff package; reject any different or ambiguous payload.
            addon = Path(candidate).resolve(strict=True)
            expected = {p.relative_to(build).as_posix(): p.read_bytes()
                        for p in build.rglob('*') if p.is_file()}
            with ZipFile(addon) as archive:
                names = archive.namelist()
                if (len(names) != len(set(names))
                    or {name for name in names if not name.endswith('/')} != set(expected)
                    or any(archive.read(name) != data for name, data in expected.items())):
                    raise ValueError('P004_TEST_XPI does not exactly match the local test build')
        else:
            with ZipFile(addon, 'w') as archive:
                for path in build.rglob('*'):
                    if path.is_file():
                        archive.write(path, path.relative_to(build))
        # Derive a stable extension URL only in the caller-owned restart fixture.
        extension = str(uuid.uuid4() if isolated_profile is None else
                        uuid.uuid5(uuid.NAMESPACE_URL, str(profile.resolve())))
        with socket.socket() as probe:
            probe.bind((HOST, 0))
            port = probe.getsockname()[1]
        # No external resources. Block non-loopback HTTP(S) in the temporary profile.
        prefs = {
            'marionette.port': port,
            'extensions.webextensions.uuids': json.dumps({addon_id: extension}),
            'browser.shell.checkDefaultBrowser': False,
            'browser.startup.page': 0,
            'network.proxy.type': 1, 'network.proxy.no_proxies_on': HOST,
            'network.proxy.http': HOST, 'network.proxy.http_port': 1,
            'network.proxy.ssl': HOST, 'network.proxy.ssl_port': 1,
            'network.captive-portal-service.enabled': False,
            'network.connectivity-service.enabled': False,
        }
        if download_dir is not None:
            prefs.update({
                'browser.download.folderList': 2, 'browser.download.dir': str(download_dir),
                'browser.download.useDownloadDir': True,
                'browser.helperApps.neverAsk.saveToDisk': 'application/json',
            })
        (profile / 'user.js').write_text(''.join(
            f'user_pref({json.dumps(k)}, {json.dumps(v)});\n' for k, v in prefs.items()))
        # Access to moz-extension: pages requires Firefox's testing flag.
        # Never attach to an existing browser or use a regular profile.
        cmd = [os.environ.get('FIREFOX_BIN', 'firefox'), '--headless', '--no-remote',
               '--profile', temp, '--marionette', '--remote-allow-system-access', 'about:blank']
        proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            end = time.monotonic() + 45
            while proc.poll() is None and time.monotonic() < end:
                try:
                    connection = socket.create_connection((HOST, port), timeout=30)
                    break
                except ConnectionRefusedError:
                    time.sleep(.1)
            else:
                raise RuntimeError('Firefox did not start')
            with connection:
                driver = Marionette(connection)
                driver.manifest = manifest
                driver.call('Addon:Install', path=str(addon), temporary=True)
                yield driver, 'moz-extension://' + extension + '/'
                if isolated_profile is not None:
                    driver.call('Marionette:Quit', flags=['eAttemptQuit'])
                    assert proc.wait(timeout=20) == 0, 'Firefox did not shut down cleanly'
        finally:
            if proc.poll() is None:
                proc.terminate()
            try:
                proc.wait(timeout=8)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path.split('?')[0] != '/':
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Security-Policy', "default-src 'none'; form-action 'none'; script-src 'unsafe-inline'")
        self.end_headers()
        self.wfile.write(self.server.html.encode())


def setup(d, extension, profiles, *, password=None):
    d.navigate(extension + d.manifest['options_ui']['page'])
    d.until("!document.querySelector('#create-vault').hidden")
    d.js("""
        const el = id => document.getElementById(id);
        el('new-password').value = el('confirm-password').value = arguments[0] ?? crypto.randomUUID();
        el('create').click();
    """, password)
    d.until("!document.querySelector('#settings').hidden && document.querySelector('#message').textContent === '已完成'")
    for name, fields in profiles.items():
        d.js("""
            const el = id => document.getElementById(id);
            el('template').value = 'custom';
            el('new-profile').click();
            el('profile-name').value = arguments[0];
            for (const [key, value] of Object.entries(arguments[1])) {
                el('add-field').click();
                const row = el('field-list').lastElementChild;
                const set = (k, v) => row.querySelector('[data-field="'+k+'"]').value = v;
                set('key', key);
                set('label', key);
                set('type', key === 'birth_date' ? 'date' : 'text');
                set('value', value);
            }
            el('save-profile').click();
        """, name, fields)
        d.until("document.querySelector('#message').textContent === '已完成'")
    d.navigate(extension + d.manifest['browser_action']['default_popup'])
    d.until("document.querySelector('#profiles').options.length > 0")
    assert not d.js("return document.querySelector('#cloud').checked")


class Forms:
    def __init__(self, driver, server):
        self.d, self.server = driver, server
        self.popup = driver.call('WebDriver:GetWindowHandle')['value']
        self.page = driver.call('WebDriver:NewWindow', type='tab')['handle']
        self.url = 'http://127.0.0.1:%d/' % server.server_port

    def open(self, html):
        self.server.html = """<!doctype html><meta charset=utf-8>
            <script>
            document.addEventListener('submit', e => { e.preventDefault(); document.body.dataset.submit='yes'; });
            document.addEventListener('input', e => {
                const t = e.target;
                t.dataset.writes = String(Number(t.dataset.writes || 0) + 1);
            }, true);
            </script><form>""" + html + '<button>Submit</button></form>'
        self.d.switch(self.page)
        self.d.navigate(self.url)

    def controls(self):
        self.d.switch(self.page)
        return self.d.js("""
            if (document.body.dataset.submit) throw Error('submit');
            const controls = [...document.querySelectorAll('input,select,textarea')];
            if (controls.some(n=>!n.id) || new Set(controls.map(n=>n.id)).size !== controls.length)
                throw Error('A fixture must identify every control uniquely');
            return Object.fromEntries(Array.from(controls,
                n=>[n.id,[n.type==='checkbox'||n.type==='radio'?n.checked:n.value,Number(n.dataset.writes||0)]]));
        """)

    def activate(self):
        # Drive the real popup document while keeping the fixture as the active tab.
        self.d.switch(self.popup)
        result = self.d.call('WebDriver:ExecuteAsyncScript', script="""
            const [url,done]=arguments;
            browser.tabs.query({currentWindow:true}).then(async tabs => {
                const target=tabs.find(t=>t.url===url);
                if(!target) return done('fixture tab missing');
                await browser.tabs.update(target.id,{active:true});
                done(true);
            }).catch(e=>done(e.message));
        """, args=[self.url], sandbox=None, newSandbox=True)['value']
        assert result is True, result

    def preview(self, other=None):
        self.activate()
        self.d.js("""
            if(arguments[0]) {
                const select=document.getElementById(arguments[0]);
                select.selectedIndex=1;
                select.dispatchEvent(new Event('change'));
            }
            document.getElementById('fill').click();
        """, other)
        self.d.until("!document.querySelector('#fill').disabled")
        return self.d.js("""
            return [...document.querySelectorAll('#rows label')].map(l=>[l.textContent,l.querySelector('input').checked]);
        """)

    def perform(self, button, approve_all=False):
        self.activate()
        self.d.js("""
            if(arguments[1]) for(const n of document.querySelectorAll('#rows input:not(:checked)')) n.click();
            const btn=document.getElementById(arguments[0]);
            if(btn.hidden || btn.disabled) throw Error('unavailable '+btn.id);
            btn.click();
        """, button, approve_all)
        self.d.until("!document.querySelector('#fill').disabled")
        return self.d.js("return document.querySelector('#message').textContent")


OWN = 'own@example.invalid'
OTHER = 'other@example.invalid'
PRIMARY = '<fieldset><legend>本人</legend><label>Email<input id="a" type=email></label></fieldset>'
NESTED = """<fieldset><legend>家屬</legend><fieldset><legend>聯絡資料</legend>
            <label>Email<input id="b" type=email></label></fieldset></fieldset>"""
FAMILY = '<fieldset><legend>家屬</legend><label>Email<input id="b" type=email></label></fieldset>'
EXTRA = '<fieldset><legend>家屬</legend><label>City<input id="c"></label></fieldset>'


def check(f, case, html, expected, *, other=None, confirm=(), reasons=(), before='', after=None, mounted=(), preview_values=None, skipped_reason=''):
    """Verify actual controls and count even transient input events on forbidden targets."""
    f.open(html)
    initial = f.controls()
    rows = f.preview(other)
    summary = f.d.js("""
        const box=document.getElementById('unfilled');
        if (!box || !box.getClientRects().length) return '';
        if (!box.open) box.querySelector('summary').click();
        return box.querySelector('ul').innerText;
    """)
    assert f.controls() == initial, 'preview changed form'
    if before:
        f.d.js(before)
    ready = f.controls()
    report = f.perform('apply', approve_all=bool(confirm)) if rows else ''
    filled = f.controls()
    for key in mounted:
        ready[key] = ['', 0]
    wanted = {**ready, **{k: [v, 1] for k, v in expected.items()}}
    assert filled == wanted, (case, rows, {k:v for k,v in filled.items() if wanted.get(k)!=v}, expected)
    if rows:
        assert f'已填寫 {len(expected)} 欄' in report, report
        if reasons:
            assert '欄未列入' in report, report
        if after:
            for key, value in after.items():
                f.d.js('document.getElementById(arguments[0]).value=arguments[1]', key, value)
        undo = f.perform('undo')
        final = f.controls()
        restored = {**ready, **{k: [ready[k][0], 2] for k in expected}}
        for key, value in (after or {}).items():
            restored[key] = [value, 1]
        assert final == restored, (case, final, restored)
        assert f'已復原 {len(expected) - len(after or {})} 欄' in undo, undo
    if preview_values is not None:
        assert [text.split(' → ')[-1] for text,enabled in rows if enabled] == preview_values, (case, rows)
        assert len(rows) == len(preview_values), (case, rows)
    elif not before:
        assert len(rows) == len(expected), (case, rows)
    if skipped_reason:
        assert skipped_reason in report, (case, report)
    assert [text.split(' → ')[-1] for text, checked in rows if not checked] == list(confirm), rows
    for reason in reasons:
        assert reason in summary, (case, reason, summary)
    print('PASS', case, len(expected), 'writes, 0 extra')


def development(f):
    check(f, 'default', PRIMARY + NESTED, {'a': OWN}, reasons=('未指定',))
    check(f, 'explicit', PRIMARY + NESTED, {'a': OWN, 'b': OTHER}, other='family', confirm=(OTHER,))
    check(f, 'repeated', PRIMARY + FAMILY + EXTRA, {'a': OWN}, other='family', reasons=('多個',))
    check(f, 'new-group', PRIMARY + FAMILY, {'a': OWN}, other='family', confirm=(OTHER,),
          before="document.querySelector('form').insertAdjacentHTML('beforeend'," + json.dumps(EXTRA) + ")")
    check(f, 'owner-change', PRIMARY + NESTED, {'a': OWN}, other='family', confirm=(OTHER,),
          before="document.querySelector('form>fieldset:nth-child(2)>legend').textContent='本人'")
    check(f, 'manual', PRIMARY + NESTED, {'a': OWN}, other='family', confirm=(OTHER,),
          before="document.getElementById('b').value='manual'", after={'a':'new edit'})
    check(f, 'unknown-and-empty', """<label>Company<input id=d></label><label>Reference<input id=e></label>
          <label>City<input id=f value=Keep></label>""", {},
          reasons=('Company','無可用資料','Reference','無法判定','City','已有內容'))
    check(f, 'nested-guard', PRIMARY + """<fieldset><legend>家屬</legend>
          <fieldset><legend>收件人</legend><label>Email<input id=m type=email></label></fieldset>
          <fieldset><legend>Payment</legend><label>City<input id=n></label></fieldset>
          <input id=p type=password><input id=q name=email readonly><input id=z autocomplete=one-time-code>
          <input id=u type=checkbox><input id=v name=email hidden><input id=w name=email disabled>
          </fieldset>""", {'a': OWN}, other='recipient', reasons=('不明',))


def holdout(f):
    # Score independently so a failure cannot suppress the remaining examples.
    cases = [
        ('jp-delivery', PRIMARY + """<fieldset><legend>受取人</legend>
          <fieldset><legend>連絡先</legend><label>メールアドレス<input id=mail type=email></label></fieldset>
          <fieldset><legend>住所</legend><label>市区町村<input id=town></label>
          <label>電話番号<input type=tel id=tel></label></fieldset></fieldset>""",
         {'a': OWN, 'mail': OTHER, 'town': 'South'},
         dict(other='recipient', confirm=(OTHER, 'South'), reasons=('無可用資料',))),
        ('english-surname', """<fieldset><legend>Family member #2</legend>
          <label>Family name<input id=surname name="familyName"></label>
          <label>Given name<input id=given></label></fieldset>""",
         {'surname': 'Example', 'given': 'Blair'},
         dict(other='family', confirm=('Example', 'Blair'))),
        ('occupied-other', PRIMARY + """<fieldset><legend>Emergency contact (1)</legend>
          <input id=first type=email value="original@example.invalid"></fieldset>
          <fieldset><legend>Emergency contact #2</legend><input id=last type=email></fieldset>""",
         {'a': OWN}, dict(other='family', reasons=('多個','已有內容'))),
        ('duplicate-role', PRIMARY + """<fieldset><legend>同行者</legend>
          <input id=first type=email><input id=last type=email><label>City<input id=town></label>
          </fieldset>""", {'a': OWN, 'town': 'South'}, dict(other='family', confirm=('South',), reasons=('多個',))),
        ('added-during-apply', PRIMARY + NESTED, {'a': OWN}, dict(other='family', confirm=(OTHER,),
          mounted=('c',), before="document.getElementById('a').oninput=e=>e.target.value && document.querySelector('form').insertAdjacentHTML('beforeend',"
                 + json.dumps(EXTRA) + ")")),
        ('slotted', PRIMARY + """<div id=wrap><label>Email<input id=slotmail type=email></label></div>
          <script>document.getElementById('wrap').attachShadow({mode:'open'}).innerHTML =
          '<fieldset><legend>配送先</legend><slot></slot></fieldset>';</script>""",
         {'a': OWN, 'slotmail': OTHER}, dict(other='recipient', confirm=(OTHER,))),
        ('two-travellers', PRIMARY + """<fieldset><legend>Passenger 1</legend><label>Email<input id=p1></label></fieldset>
          <fieldset><legend>Passenger 2</legend><label>Email<input id=p2></label></fieldset>""",
         {'a': OWN}, dict(reasons=('不明',))),
        ('disagree', PRIMARY + """<fieldset><legend>Recipient</legend>
          <label>Last name<input id=field autocomplete=given-name></label></fieldset>""",
         {'a': OWN}, dict(other='recipient', reasons=('無法判定',))),
        ('no-suggestion', """<fieldset><legend>家人</legend><label>City<input id=town></label></fieldset>""",
         {}, dict(reasons=('未指定',))),
        ('two-sections', """<fieldset><legend>Contact</legend><label>Name<input id=x></label></fieldset>
          <fieldset><legend>Details</legend><label>Family name<input id=y></label></fieldset>""",
         {'x': 'Alex Demo', 'y': 'Demo'}, {}),
    ]
    score(f, cases)


def boundaries(f):
    # Keep the limit case out of routine examples: it intentionally exceeds
    # the product's scan cap and should fail closed rather than infer uniqueness.
    many = ''.join(f'<input id="q{i}">' for i in range(178))
    cases = [
        ('legend-only-belongs-to-parent', '<fieldset><label>Email<input type=email id=a></label>' +
            FAMILY + '</fieldset>', {'a': OWN}, dict(reasons=('未指定',))),
        ('conflicting-owner', PRIMARY + """<fieldset><legend>家屬</legend>
          <fieldset><legend>本人</legend><label>City<input id=t></label></fieldset></fieldset>""",
         {'a': OWN}, dict(other='family', reasons=('不明',))),
        ('required-surname', """<fieldset><legend>Family member</legend>
          <label>Family name *<input id=entry required></label></fieldset>""",
         {'entry': 'Example'}, dict(other='family', confirm=('Example',))),
        ('scan-limit', PRIMARY + FAMILY + many + EXTRA, {'a': OWN},
         dict(other='family', reasons=('掃描',))),
    ]
    score(f, cases)

    # Selecting a person is not consent to write unchecked suggestions.
    f.open(PRIMARY + FAMILY)
    rows = f.preview('family')
    assert [checked for _, checked in rows] == [True, False], rows
    report = f.perform('apply')
    assert '1 欄未勾選' in report, report
    assert f.controls() == {'a':[OWN,1], 'b':['',0]}
    f.perform('undo')
    assert f.controls() == {'a':['',2], 'b':['',0]}
    print('PASS explicit person, unchecked row')

    # If saved rules cannot be matched safely, don't silently forget a skip.
    f.open(PRIMARY)
    assert len(f.preview()) == 1
    f.d.js("""
        const box=document.getElementById('corrections');
        if(!box.open)box.querySelector('summary').click();
        const edit=box.querySelector('select');
        edit.value='-';
        edit.dispatchEvent(new Event('change',{bubbles:true}));
        document.getElementById('save-mappings').click();
    """)
    f.d.until("document.getElementById('message').textContent.includes('已儲存')")
    assert not f.preview()
    assert '已記住略過' in f.d.js("return document.getElementById('unfilled-list').textContent")
    assert f.controls() == {'a':['',0]}
    f.open(PRIMARY + FAMILY + many + EXTRA)
    initial = f.controls()
    rows = f.preview()
    status = f.d.js("return document.getElementById('message').textContent")
    assert not rows and '無法核對' in status, (rows, status)
    assert f.controls() == initial
    print('PASS scan-limit with saved skip')


def score(f, cases):
    failures = []
    for name, html, expected, options in cases:
        try:
            check(f, name, html, expected, **options)
        except AssertionError as error:
            print('FAIL', name, error)
            failures.append(name)
    assert not failures, failures


def keyboard(f):
    # The last string is identical to the one seen at preview/readback.
    # Firefox still delivered a real edit, so the user must retain ownership.
    def edit():
        target = f.d.call('WebDriver:FindElement', using='css selector', value='#town')['value']
        f.d.call('WebDriver:ElementSendKeys', id=next(iter(target.values())), text='x\ue003')

    html = PRIMARY + '<label>City<input id=town></label>'
    f.open(html)
    assert len(f.preview()) == 2
    f.d.switch(f.page)
    edit()
    edited = f.controls()
    assert edited['town'] == ['', 2], edited
    report = f.perform('apply')
    current = f.controls()
    assert current == {**edited, 'a': [OWN, 1]}, (report, current)
    f.perform('undo')
    assert f.controls() == {**edited, 'a': ['', 2]}
    print('PASS user-cleared before apply')

    f.open(html)
    assert len(f.preview()) == 2
    f.perform('apply')
    assert f.controls() == {'a': [OWN, 1], 'town': ['North', 1]}
    edit()
    edited = f.controls()
    assert edited['town'] == ['North', 3], edited
    report = f.perform('undo')
    current = f.controls()
    assert current == {**edited, 'a': ['', 2]}, (report, current)
    print('PASS user-edited before undo')


def run(d, extension, server, suite):
    setup(d, extension, {'本人': {'email': OWN, 'city': 'North', 'family_name':'Demo', 'given_name':'Alex', 'full_name':'Alex Demo'},
                         '同行': {'email': OTHER, 'city': 'South', 'family_name':'Example', 'given_name':'Blair', 'full_name':'Blair Example'}})
    suites = {'development':development, 'holdout':holdout, 'boundaries':boundaries, 'keyboard':keyboard}
    suites[suite](Forms(d, server))


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Run with assertions enabled')
    parser = argparse.ArgumentParser()
    parser.add_argument('--wxt', action='store_true', help='Use npm run build output')
    parser.add_argument('suite', nargs='?', default='all', choices=['all','development','holdout','boundaries','keyboard'])
    args = parser.parse_args()
    build = ROOT / ('.output/firefox-mv2' if args.wxt else 'dist-firefox-offline')
    print('Testing', build.name)
    with ThreadingHTTPServer((HOST, 0), Fixture) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            suites = ['development','holdout','boundaries','keyboard'] if args.suite=='all' else [args.suite]
            for suite in suites:
                with firefox(build) as (d, extension):
                    run(d, extension, server, suite)
        finally:
            server.shutdown()
