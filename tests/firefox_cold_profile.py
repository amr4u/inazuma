"""Cold Firefox test of the exact unsigned file, using only synthetic data."""
import argparse
import os
import tempfile
import threading
import uuid
from http.server import ThreadingHTTPServer

from firefox_forms import ROOT, HOST, Fixture, Forms, check, firefox, setup

HTML = ('<label>Email<input id="email" autocomplete="email" type="email"></label>'
        '<label>Given name<input id="given" autocomplete="given-name"></label>'
        '<label>Family name<input id="family" autocomplete="family-name" value="Preserve"></label>')
PROFILE = {'given_name': 'Robin', 'family_name': 'Example', 'email': 'robin@example.invalid'}
TARGETS = {'email': PROFILE['email'], 'given': PROFILE['given_name']}


def run():
    assert os.environ.get('P004_TEST_XPI'), 'Set P004_TEST_XPI to the exact candidate.'
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--wxt', action='store_true')
    build = ROOT / ('.output/firefox-mv2' if parser.parse_args().wxt else 'dist-firefox-offline')
    (ROOT / '.test-dist').mkdir(exist_ok=True)
    password = str(uuid.uuid4())
    with tempfile.TemporaryDirectory(dir=ROOT / '.test-dist') as profile, ThreadingHTTPServer((HOST, 0), Fixture) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with firefox(build, isolated_profile=profile) as (d, extension):
                setup(d, extension, {'Synthetic': PROFILE}, password=password)
                check(Forms(d, server), 'before cold restart', HTML, TARGETS)
            # New Firefox process and explicit temporary reinstall, not a signed install.
            with firefox(build, isolated_profile=profile) as (d, extension):
                d.navigate(extension + d.manifest['browser_action']['default_popup'])
                d.until("!document.querySelector('#locked').hidden")
                assert d.js("return document.querySelector('#ready').hidden")
                form = Forms(d, server)
                form.open(HTML)
                initial = form.controls()
                form.activate()
                d.js("""document.querySelector('#unlock-password').value=arguments[0];
                        document.querySelector('#unlock').click();""", str(uuid.uuid4()))
                d.until("!document.querySelector('#unlock').disabled && document.querySelector('#message').textContent.includes('密碼不正確')")
                assert d.js("return !document.querySelector('#locked').hidden && document.querySelector('#ready').hidden")
                assert form.controls() == initial
                print('PASS cold restart stays locked, wrong password rejected, 0 writes')
                form.activate()
                d.js("""document.querySelector('#unlock-password').value=arguments[0];
                        document.querySelector('#unlock').click();""", password)
                d.until("!document.querySelector('#ready').hidden && document.querySelector('#profiles').options.length === 1")
                assert d.js("return document.querySelector('#profiles').selectedOptions[0].textContent.trim()") == 'Synthetic（3 欄位）'
                assert not d.js("return document.querySelector('#cloud').checked")
                assert form.controls() == initial
                check(form, 'after cold unlock; restored profile, prefilled control retained', HTML, TARGETS)
        finally:
            server.shutdown()


if __name__ == '__main__':
    run()
