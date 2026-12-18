# Inazuma v0.2.1 release candidate

## Changes since v0.2.0

- Improve Japanese, English and Taiwan Traditional Chinese matching for names, dates, phone and address fields, including split fields and delayed selects. Taiwan address matching distinguishes 樓層 from 大樓名稱 and preserves a following 室.
- Keep separate people’s fields distinct. Preserve existing values and manual edits, and refuse ambiguous or contradictory options instead of guessing.
- Improve encrypted Profile backup/import, shared Profile fields and recovery; overlapping saves and backup imports cannot replace each other. Lock cancels an unfinished unlock. A change invalidates older previews even when the Profile ID is unchanged. Paused keys keep their site corrections dormant until resumed. The extension still previews changes and does not submit the form.
- External AI stays optional. Suggestions require confirmation. Cloudflare receives limited structural signals and the available standard Profile categories relevant to the current batch. This may reveal which categories are populated. Offline mocks verify that Profile values, raw labels and URLs are not sent. This does not establish live accuracy gains.

## Validation boundaries

Test the exact unsigned payload intended for review. Local Firefox runs use temporary installation and synthetic fixtures. Desktop narrow-window checks do not establish Android behavior. A prior Android 17 emulator run covered an earlier temporary build. Signed install and upgrade, physical Android and live AI effectiveness remain separate acceptance checks.

## Reproduce desktop checks

Use Firefox 153 and the local build. For example, set `FIREFOX_BIN` to Firefox and run `python3 -B tests/firefox_journeys.py languages` (one suite per invocation). The harness uses a disposable Firefox profile and loopback fixtures. The HTTPS groups additionally require NSS `certutil` and Python `cryptography`. The optional React groups use local React and React DOM 18.3.1 UMD builds at `.test-dist/react-fixture/node_modules`. No real account or service keys are needed.

To test one exact unsigned payload, archive the **contents** of `dist-firefox-offline/` with `manifest.json` at the root. Set `P004_TEST_XPI` to its absolute path. The harness checks every file against the local build before temporary installation. The following commands cover the Desktop journeys, additional forms, cold restart, encrypted transfer and shared sources.

```sh
python3 -B tests/firefox_journeys.py all --preflight
python3 -B tests/firefox_journeys.py all
python3 -B tests/firefox_forms.py all
python3 -B tests/firefox_cold_profile.py
python3 -B tests/firefox_backup_profile.py
python3 -B tests/firefox_backup_sources.py
```

## Maintainer checklist

### Before creating a tag

1. Review the candidate on its own branch. Run `npm ci --ignore-scripts --no-audit --no-fund`, `npm test`, `npm run typecheck:core`, `npx --no-install tsc -p tsconfig.check-ui.json` and `npx --no-install web-ext lint --self-hosted --source-dir dist-firefox-offline --warnings-as-errors`.
2. Check that package, lockfile and both manifest builders agree on 0.2.1 and retain extension ID `decision-formfill@local.example`. Verify that both MIT notices match the source copies in the unsigned payload. Run the Desktop checks above. Record the reviewed commit and tree. Confirm the default branch has the reviewed packaging helper, including the source archive allowlist for both licenses. The workflow reads automation from the default branch.
3. Keep the existing v0.2.0 release and tag unchanged. The `prepare` command requires an existing matching tag and cannot be used for a pre-tag dry run.

### After an authorized tag exists

1. Verify that `git rev-parse 'refs/tags/v0.2.1^{commit}'` and `git rev-parse HEAD` both equal the reviewed commit. Use a clean checkout with no existing `release/` directory. Rebuild the offline payload and run `python3 scripts/firefox-release.py prepare` to inspect source and unpacked archives before publication.
2. Only after release approval, publish a prerelease for the existing tag. Publication triggers Mozilla signing. Verify all four assets and checksums before announcing signed availability.
3. On a disposable Desktop profile, check normal signed installation, upgrade from signed v0.2.0, restart, unlock, fill and undo. Record Android and AI results separately.
