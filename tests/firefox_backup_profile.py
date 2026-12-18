"""Export a synthetic encrypted backup and import it in a clean Firefox profile."""
import json
import os
import tempfile
import threading
import time
import uuid
from http.server import ThreadingHTTPServer
from pathlib import Path

from firefox_cold_profile import HTML, PROFILE, TARGETS
from firefox_forms import ROOT, HOST, Fixture, Forms, check, firefox, setup


def await_download(folder):
    name = folder / 'decision-formfill-encrypted-backup.json'
    limit = time.monotonic() + 20
    while time.monotonic() < limit:
        try:
            raw = name.read_bytes()
            return name, raw, json.loads(raw)
        except (FileNotFoundError, ValueError):
            time.sleep(0.05)
    raise AssertionError('Options download did not complete')


def select_backup(driver, path, password, *, confirmation=None):
    driver.js("document.querySelector('#import-file').value=''")
    target = driver.call('WebDriver:FindElement', using='css selector', value='#import-file')['value']
    driver.call('WebDriver:ElementSendKeys', id=next(iter(target.values())), text=str(path))
    driver.js("""document.querySelector('#import-password').value=arguments[0];
                 setTimeout(() => document.querySelector('#import-vault').click(), 50);""", password)
    if confirmation is None:
        return
    answer_confirm(driver, '覆蓋現有的全部 Profile 和 API 設定', confirmation)


def answer_confirm(driver, expected, confirmation):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        try:
            dialog = driver.call('WebDriver:GetAlertText')['value']
        except RuntimeError as error:
            if error.args[0][1] != 'no such alert':
                raise
            time.sleep(.05)
            continue
        assert expected in dialog, dialog
        driver.call('WebDriver:AcceptAlert' if confirmation else 'WebDriver:DismissAlert')
        return
    raise AssertionError('Expected confirmation not shown: ' + expected)


def set_limit(driver, limit):
    driver.js("""document.querySelector('#limit').value=arguments[0];
                 document.querySelector('#save-limit').click();""", limit)
    driver.until("document.querySelector('#message').textContent === '已完成'")


def run(require_cancel_notice=False):
    assert os.environ.get('P004_TEST_XPI'), 'Set P004_TEST_XPI to the exact candidate.'
    build = ROOT / 'dist-firefox-offline'
    (ROOT / '.test-dist').mkdir(exist_ok=True)
    password = str(uuid.uuid4())
    with tempfile.TemporaryDirectory(dir=ROOT / '.test-dist') as tmp, ThreadingHTTPServer((HOST, 0), Fixture) as server:
        folder = Path(tmp)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with firefox(build, download_dir=folder) as (d, ext):
                setup(d, ext, {'Synthetic': PROFILE}, password=password)
                d.navigate(ext + d.manifest['options_ui']['page'])
                d.until("!document.querySelector('#settings').hidden")
                set_limit(d, 1234)
                d.js("document.querySelector('#export-vault').click()")
                backup, raw, envelope = await_download(folder)
                assert envelope['version'] == 1 and set(envelope) == {'version', 'data', 'key'}
                assert all(v.encode() not in raw for v in (*PROFILE.values(), 'Synthetic', password))
                print('PASS Options downloaded opaque backup; no fixture names, values or password in file')
            corrupt = folder / 'changed-encrypted-backup.json'
            ciphertext = envelope['data']['ciphertext']
            envelope['data']['ciphertext'] = ('A' if ciphertext[0] != 'A' else 'B') + ciphertext[1:]
            corrupt.write_text(json.dumps(envelope))
            with firefox(build) as (d, ext):
                d.navigate(ext + d.manifest['options_ui']['page'])
                d.until("!document.querySelector('#create-vault').hidden")
                for path, candidate_password, label in (
                    (backup, str(uuid.uuid4()), 'wrong password'),
                    (corrupt, password, 'changed ciphertext'),
                ):
                    select_backup(d, path, candidate_password)
                    d.until("document.querySelector('#message').textContent.includes('備份密碼錯誤或備份資料已損壞')")
                    assert d.js("return !document.querySelector('#create-vault').hidden && document.querySelector('#settings').hidden")
                    print('PASS clean profile rejected ' + label + ', still uninitialized')
                select_backup(d, backup, password)
                d.until("document.querySelector('#message').textContent === '已完成' && !document.querySelector('#settings').hidden")
                assert d.js("return document.querySelector('#profile-picker').selectedOptions[0].textContent") == 'Synthetic'
                d.navigate(ext + d.manifest['browser_action']['default_popup'])
                d.until("!document.querySelector('#ready').hidden")
                assert not d.js("return document.querySelector('#cloud').checked")
                check(Forms(d, server), 'imported Profile fills and undoes; existing field retained', HTML, TARGETS)
            with firefox(build) as (d, ext):
                original = dict(PROFILE, given_name='Casey', email='casey@example.invalid')
                setup(d, ext, {'Existing': original}, password=str(uuid.uuid4()))
                d.navigate(ext + d.manifest['options_ui']['page'])
                d.until("!document.querySelector('#settings').hidden && document.querySelector('#profile-picker').options.length === 1")
                select_backup(d, backup, password, confirmation=False)
                d.until("['已完成','已取消匯入，原資料未變更'].includes(document.querySelector('#message').textContent)")
                notice = d.js("return document.querySelector('#message').textContent")
                assert d.js("return document.querySelector('#profile-picker').selectedOptions[0].textContent") == 'Existing'
                print('PASS dismissed overwrite; existing Profile remains; notice=' + notice)
                select_backup(d, corrupt, password, confirmation=True)
                d.until("document.querySelector('#message').textContent.includes('備份密碼錯誤或備份資料已損壞')")
                assert d.js("return document.querySelector('#profile-picker').selectedOptions[0].textContent") == 'Existing'
                print('PASS confirmed but corrupt backup was refused; existing Profile remains')
                d.navigate(ext + d.manifest['browser_action']['default_popup'])
                d.until("!document.querySelector('#ready').hidden")
                check(Forms(d, server), 'after rejected overwrite, original Profile fills and undoes', HTML,
                      {'given': original['given_name'], 'email': original['email']})
                if require_cancel_notice:
                    assert notice == '已取消匯入，原資料未變更', f'Cancel reported as {notice!r}'

            with firefox(build) as (d, ext):
                setup(d, ext, {'Replace Me': original, 'Also Replace Me': {'given_name': 'Taylor'}},
                      password=str(uuid.uuid4()))
                options = ext + d.manifest['options_ui']['page']
                d.navigate(options)
                d.until("!document.querySelector('#settings').hidden && document.querySelector('#profile-picker').options.length === 2")
                set_limit(d, 2345)
                select_backup(d, backup, password, confirmation=True)
                d.until("document.querySelector('#message').textContent === '已完成'")
                d.navigate(options)  # Ensure the rendered state is not just an import dialog side effect.
                d.until("!document.querySelector('#settings').hidden && document.querySelector('#profile-picker').options.length === 1")
                assert d.js("return document.querySelector('#profile-picker').selectedOptions[0].textContent") == 'Synthetic'
                assert d.js("return document.querySelector('#limit').valueAsNumber") == 1234
                assert d.js("return document.querySelector('#provider-status').textContent") == '尚未設定 Token'
                print('PASS confirmed valid overwrite replaced both old Profiles and restored the backed-up local limit')
                d.navigate(ext + d.manifest['browser_action']['default_popup'])
                d.until("!document.querySelector('#ready').hidden")
                assert not d.js("return document.querySelector('#cloud').checked")
                check(Forms(d, server), 'confirmed overwrite: imported Profile fills and undoes', HTML, TARGETS)

        finally:
            server.shutdown()


if __name__ == '__main__':
    import sys
    run(require_cancel_notice='--require-cancel-notice' in sys.argv)
