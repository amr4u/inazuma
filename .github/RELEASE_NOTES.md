# Inazuma v0.2.1 — Firefox prerelease

This draft is for the next **prerelease**. Do not announce a signed package before Mozilla signing and artifact verification succeed.

- Better local matching for Japanese, English and Taiwan Traditional Chinese forms, including split address/phone inputs and delayed selectors.
- Better separation of fields belonging to other people; preserves existing values and manual edits, with preview and undo.
- Improved encrypted Profile backup and restore. The extension never submits forms automatically.
- Optional AI assistance still requires opt-in. Offline tests verify the safeguards; no claim is made about improved live AI accuracy.

Signed installation and upgrade, Android on a physical device, and live AI effectiveness are distinct acceptance checks. See [candidate validation and maintainer checklist](../docs/NEXT-RELEASE.md).

After signing, verify each release asset against `SHA256SUMS.txt`. On desktop, use Firefox's **Install Add-on From File** to install the signed XPI. The unpacked ZIP is unsigned and only for temporary development loading; the source ZIP is the reproducible submission.
