"""Verify that a portable Firefox backup keeps an explicit Profile source link."""
import os
import tempfile
import threading
import uuid
from http.server import ThreadingHTTPServer
from pathlib import Path

from firefox_backup_profile import answer_confirm, await_download, select_backup
from firefox_cold_profile import HTML, PROFILE
from firefox_forms import ROOT, HOST, Fixture, Forms, check, firefox, setup


def select_named(driver, css, label):
    driver.js("""const el = document.querySelector(arguments[0]);
                 const opt = Array.from(el.options).find(o => o.textContent === arguments[1]);
                 if (!opt) throw new Error('Fixture option missing');
                 el.value = opt.value;
                 el.dispatchEvent(new Event('change', {bubbles:true}));""", css, label)


def run():
    assert os.environ.get('P004_TEST_XPI'), 'Set P004_TEST_XPI to the exact candidate.'
    build = ROOT / 'dist-firefox-offline'
    (ROOT / '.test-dist').mkdir(exist_ok=True)
    owner = dict(PROFILE, phone='03-1234-5678')
    shared = {'email': 'shared-contact@example.invalid'}
    password = str(uuid.uuid4())
    with tempfile.TemporaryDirectory(dir=ROOT / '.test-dist') as tmp, ThreadingHTTPServer((HOST, 0), Fixture) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with firefox(build, download_dir=Path(tmp)) as (d, ext):
                setup(d, ext, {'Owner': owner, 'Shared contact': shared}, password=password)
                options = ext + d.manifest['options_ui']['page']
                d.navigate(options)
                d.until("!document.querySelector('#settings').hidden && document.querySelector('#profile-picker').options.length === 2")
                select_named(d, '#profile-picker', 'Owner')
                d.until("document.querySelector('#profile-name').value === 'Owner'")
                select_named(d, '#source-contact', 'Shared contact')
                d.js("setTimeout(() => document.querySelector('#save-profile').click(), 50)")
                answer_confirm(d, '變更來源會清除相關網站配對', False)
                d.until("document.querySelector('#message').textContent.includes('已取消儲存')")
                d.navigate(options)
                d.until("document.querySelector('#profile-name').value === 'Owner'")
                assert d.js("return document.querySelector('#source-contact').value") == ''
                print('PASS cancelled link change reports cancellation and preserves local source')
                select_named(d, '#source-contact', 'Shared contact')
                d.js("setTimeout(() => document.querySelector('#save-profile').click(), 50)")
                answer_confirm(d, '變更來源會清除相關網站配對', True)
                d.until("document.querySelector('#message').textContent === '已完成'")
                d.navigate(options)
                d.until("document.querySelector('#profile-picker').options.length === 2")
                select_named(d, '#profile-picker', 'Owner')
                d.until("document.querySelector('#profile-name').value === 'Owner' && document.querySelector('#source-contact').selectedOptions[0].textContent === 'Shared contact'")
                d.js("document.querySelector('#export-vault').click()")
                backup, raw, _ = await_download(Path(tmp))
                assert all(x.encode() not in raw for x in ('Owner', 'Shared contact', password, *owner.values(), *shared.values()))
            with firefox(build) as (d, ext):
                d.navigate(ext + d.manifest['options_ui']['page'])
                d.until("!document.querySelector('#create-vault').hidden")
                select_backup(d, backup, password)
                d.until("document.querySelector('#message').textContent === '已完成' && document.querySelector('#profile-picker').options.length === 2")
                select_named(d, '#profile-picker', 'Owner')
                d.until("document.querySelector('#profile-name').value === 'Owner' && document.querySelector('#source-contact').selectedOptions[0].textContent === 'Shared contact'")
                d.navigate(ext + d.manifest['browser_action']['default_popup'])
                owner_label = "Array.from(document.querySelector('#profiles').options).find(o=>o.textContent.startsWith('Owner（')).textContent"
                d.until("!document.querySelector('#ready').hidden && document.querySelector('#profiles').options.length === 2")
                select_named(d, '#profiles', d.js('return ' + owner_label))
                d.until("document.querySelector('#profiles').selectedOptions[0].textContent.startsWith('Owner（')")
                assert not d.js("return document.querySelector('#cloud').checked")
                check(Forms(d, server), 'restored linked owner: use shared email, retain blank phone, keep own name',
                      HTML + '<label>Phone<input id="phone" autocomplete="tel" type="tel"></label>',
                      {'given': owner['given_name'], 'email': shared['email']})
        finally:
            server.shutdown()


if __name__ == '__main__':
    run()
