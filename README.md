# VOCAB＋集中学習 (vocab-study) — standalone iOS app

Standalone Capacitor app for the STUDIO **VOCAB** and **Focus Study**
rooms (第2弾 of the STUDIO standalone-app programme; see
`~/workspace/studio-app-gaps-2026-12-26/APP-STRATEGY.md`).

Status (2026-12-27): **prep-lane build**. Decisions are DRAFT
(`../DECISIONS.md` — app name, category and appId are pending the
owner's confirmation). The unsigned build is wired for Codemagic
(`codemagic.yaml`, workflow `ios-unsigned`) and GitHub Actions
(`.github/workflows/ios-build.yml`); signing and store submission are
later phases and are NOT set up here.

## Layout

- `www/` — assembled standalone web bundle (launcher + `vocab/` +
  `study/` + bundled material data). Regenerate with
  `node tools/assemble.cjs --site <live-site-snapshot-tree>`.
- `tools/assemble.cjs` — snapshot → www (inclusion set is documented
  in `../BUNDLE.md`).
- `tools/standalone-transform.cjs` — cuts/rewrites cross-room page
  links for standalone use and verifies none survive.
- `native/native-shell.js` — app-side shell (SW kill switch,
  localStorage backup via Preferences, media fallback), copied into
  www/ by assemble.
- `ios/` — Capacitor iOS project (deployment target iOS 16.0,
  bundle id `io.github.christopherstudio.vocabstudy` — DRAFT).

## Build (unsigned)

Codemagic: push to `main` triggers `ios-unsigned`
(npm ci → pod install → xcodebuild with CODE_SIGNING_ALLOWED=NO).
GitHub Actions: `.github/workflows/ios-build.yml` does the same on
macos-15. This repo's web assets are committed (`www/` and
`ios/App/App/public`), so CI runs no assembly step.
