"""Additional Firefox scenarios. See docs/NEXT-RELEASE.md."""
import argparse
import importlib.util
import json
import os
import shutil
import threading
import tempfile
from pathlib import Path
from http.server import ThreadingHTTPServer

from firefox_transfer import transfer
from firefox_unseen import unseen
from firefox_kin import kin
from firefox_forms import ROOT, HOST, Fixture, Forms, firefox, setup
from firefox_cases.anonymous import anonymous
from firefox_cases.east_asia import (taiwan_floor, japan_address, taiwan_address, japan_postal, japan_postal_malformed,
    taiwan_postal, taiwan_postal_prefix_only, taiwan_postal_malformed, district_loading, district_components, japan_phone_exact, japan_missing_formats)
from firefox_cases.semantics import names, purposes, input_types, state_select, country_select, calling_code_select, calling_code_select_delayed, country_select_delayed
from firefox_cases.common import PROFILE
from firefox_cases.controlled import react, rejected, stale
from firefox_cases.people import languages, groups, hierarchy, repeat, captions, cards, two_profiles
from firefox_cases.ui import toolbar, mobile, mobile_flow, MobileFixture, undo_history, expiry
from firefox_cases.workflows import paused_correction, rescan, rescan_gap, rescan_remount, cleared_shortcuts
from firefox_cases.workflows import local_tls, steps, labels, duplicate, panel_steps, mapping_boundaries, remembered_field_limits

HTTPS = (steps, labels, duplicate, panel_steps, cleared_shortcuts, mapping_boundaries, remembered_field_limits)
SUITES = {test.__name__: test for test in (
    taiwan_floor, paused_correction, toolbar, mobile, mobile_flow, *HTTPS, rescan, rescan_gap, rescan_remount, react, rejected, stale, languages, groups, hierarchy,
    repeat, captions, cards, two_profiles, anonymous, names, purposes, input_types, state_select, country_select, calling_code_select, calling_code_select_delayed, country_select_delayed, japan_address, taiwan_address, japan_postal, japan_postal_malformed,
    taiwan_postal, taiwan_postal_prefix_only, taiwan_postal_malformed, district_loading, district_components, japan_phone_exact, japan_missing_formats, transfer, unseen, kin, undo_history, expiry,
)}


def preflight(build, tests):
    """Fail before launching Firefox if a local test dependency is missing."""
    errors = []
    if not (build / 'manifest.json').is_file():
        errors.append(f'Build not found: {build.name}; run npm run build or npm run build:offline.')
    browser = os.environ.get('FIREFOX_BIN', 'firefox')
    if not shutil.which(browser):
        errors.append('Firefox not found; set FIREFOX_BIN to a local Firefox executable.')
    if any(test in HTTPS for test in tests):
        if not shutil.which('certutil'):
            errors.append('Local HTTPS suites require NSS certutil.')
        if importlib.util.find_spec('cryptography') is None:
            errors.append('Local HTTPS suites require Python cryptography.')
    if any(test in (react, rejected) for test in tests):
        deps = ROOT / '.test-dist/react-fixture/node_modules'
        for pkg in ('react', 'react-dom'):
            asset = deps / pkg / 'umd' / (pkg + '.production.min.js')
            try:
                version = json.loads((deps / pkg / 'package.json').read_text()).get('version')
            except (OSError, ValueError):
                version = None
            if not asset.is_file() or version != '18.3.1':
                errors.append(f'Missing local {pkg} 18.3.1 UMD fixture; see docs/NEXT-RELEASE.md.')
    if errors:
        raise SystemExit('Firefox preflight failed before browser launch:\n'+'\n'.join(errors))


def run(build, test):
    print('Testing', build.name, test.__name__, flush=True)
    if test is mapping_boundaries:
        with tempfile.TemporaryDirectory(dir=ROOT / '.test-dist') as temp, \
             ThreadingHTTPServer((HOST, 0), Fixture) as first, \
             ThreadingHTTPServer((HOST, 0), Fixture) as second:
            ca = local_tls(first, Path(temp), (second,))
            for server in (first,second):
                threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                with firefox(build, trusted_ca=ca) as (driver, extension):
                    setup(driver, extension, {'Synthetic': PROFILE,
                        'Second':dict(PROFILE, given_name='Casey', city='Ghent', email='casey@example.invalid')})
                    left=Forms(driver,first)
                    right=Forms(driver,second)
                    for form in (left, right):
                        form.url=form.url.replace('http:', 'https:')
                    test(left,right)
            finally:
                for server in (first,second):
                    server.shutdown()
        return
    handler = MobileFixture if test in (mobile,mobile_flow) else Fixture
    with tempfile.TemporaryDirectory(dir=ROOT / '.test-dist') as temp, ThreadingHTTPServer((HOST, 0), handler) as server:
        ca = local_tls(server, Path(temp)) if test in HTTPS else None
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with firefox(build, trusted_ca=ca) as (driver, extension):
                profiles = {'Synthetic': PROFILE}
                if test is taiwan_floor:
                    profiles['Synthetic'] = dict(street='測試路', number='8', floor='7', room='3', building='測試大樓')
                if test is paused_correction:
                    profiles['Synthetic'] = dict(email='first@example.invalid', work_email='second@example.invalid')
                if test is purposes:
                    profiles['Synthetic'] = dict(PROFILE, prefecture='Sample Province',
                                                 address='1 Sample Lane', company='Sample Workshop')
                if test in (taiwan_address, district_loading, district_components):
                    profiles['Synthetic'] = dict(country='TW', prefecture='臺北市', city='大安區',
                        postal_code='106001', address='測試路一段1號', phone='0912000000')
                if test is japan_missing_formats:
                    profiles['Synthetic'] = dict(country='JP', email='synthetic@example.invalid')
                if test is japan_phone_exact:
                    profiles['Synthetic'] = dict(country='JP', phone='03-1234-5678', email='synthetic@example.invalid')
                if test is japan_address:
                    profiles['Synthetic'] = dict(country='JP', prefecture='東京都', city='新宿区',
                        postal_code='160-0000', address='試験町1丁目2番3号', phone='09000000000')
                if test in (japan_postal, japan_postal_malformed):
                    profiles['Synthetic'] = dict(country='JP', postal_code='〒１６０－００００'
                        if test is japan_postal else '1-600-000')
                if test in (taiwan_postal, taiwan_postal_prefix_only, taiwan_postal_malformed):
                    postal = {taiwan_postal:'１０６－００１', taiwan_postal_prefix_only:'106',
                              taiwan_postal_malformed:'10-6001'}[test]
                    profiles['Synthetic'] = dict(country='TW', postal_code=postal)
                if test is calling_code_select:
                    profiles["Synthetic"] = dict(country="TW", phone_country="+886")
                if test is calling_code_select_delayed:
                    profiles["Synthetic"] = dict(country="TW", phone_country="+886", email="test@example.invalid")
                if test is country_select_delayed:
                    profiles["Synthetic"] = dict(country="TW", email="test@example.invalid")
                if test is country_select:
                    profiles["Synthetic"] = dict(country="TW")
                if test is state_select:
                    profiles["Synthetic"] = dict(country="US", state_code="CA")
                if test is two_profiles:
                    profiles['Second'] = dict(given_name='Casey', city='Ghent', email='casey@example.invalid')
                setup(driver, extension, profiles)
                forms = Forms(driver, server)
                if ca:
                    forms.url = forms.url.replace('http:', 'https:')
                test(forms)
        finally:
            server.shutdown()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('suite', choices=['all',*SUITES])
    parser.add_argument('--wxt', action='store_true')
    parser.add_argument('--from', dest='resume_at', choices=list(SUITES), help='Resume all at this suite; earlier results are not rerun')
    parser.add_argument('--preflight', action='store_true', help='Check local prerequisites without opening Firefox')
    args = parser.parse_args()
    build = ROOT / ('.output/firefox-mv2' if args.wxt else 'dist-firefox-offline')
    (ROOT / '.test-dist').mkdir(exist_ok=True)
    if args.resume_at and args.suite!='all':
        parser.error('--from is only available with all')
    tests = list(SUITES.values()) if args.suite=='all' else [SUITES[args.suite]]
    if args.resume_at:
        tests = tests[tests.index(SUITES[args.resume_at]):]
        print('Resuming', args.resume_at, '(earlier suites not rerun)', flush=True)
    preflight(build, tests)
    if args.preflight:
        print('PASS preflight for',len(tests),'Firefox suites',build.name)
        return
    for test in tests:
        run(build,test)
    print('PASS',len(tests),'Firefox suites',build.name)


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Run with assertions enabled')
    main()
