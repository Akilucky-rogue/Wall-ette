# Shipping a release: Android, iPhone and the web together

Every release goes to all three at once, with one version: `versionName`
and `versionCode` in `android/app/build.gradle`. The iPhone build and the
web app read them from there too, so the app shows the same "Version X (N)"
everywhere (TestFlight adds a run number to N: 1.11.1 (25.8)).

## Branches

| Branch | What it is | Where it goes |
|---|---|---|
| `main` | Work in progress. Every push gets the checks and an iPhone check build on GitHub. | Nowhere yet |
| `beta` | What testers have, and the web app: the web has no beta (the owner's decision, 2 December 2026), so wall-ette.com/app gets each version when testers do. | Play closed testing (later open), TestFlight, and wall-ette.com/app |
| `stable` | What everyone has. | Play production and the App Store (the web is already there) |
| `next` | The next version's work while `beta` is being tested, so a fix to the version in beta can still go main → beta alone. It joins main once that version is stable. | Nowhere yet |

Each stable release is tagged `vX.Y.Z`. Old branches are kept as
`archive/<name>` tags (December 2026).

Until Play production access and the App Store listing exist, a release
ends at beta: the web app has it, and testers on Play and TestFlight. Pushing
stable and the tag still mark the release; the stores' production steps
below start then.

## 1. Prepare, on main

1. `android/app/build.gradle`: `versionCode` + 1, and the new `versionName`.
2. `services/releaseNotes.ts`: an entry at the top, one short sentence per
   change (or none, if there's nothing to announce). A change on some of the
   apps only is `{ text, only: ['ios'] }` (`android`, `ios`, `web`): each
   app shows its own.
3. Checks: `npx tsc --noEmit`, `npm test` (every `scripts/check-*.mjs` that
   needs no emulator, about two minutes; `npm run test:emulators` runs the
   others) and `npm run build`. `node scripts/check-app-updates.mjs` prints
   Android's and the iPhone's notes, to paste. GitHub runs all of it on every
   push to any branch, and builds the Android app (Actions → Checks,
   `.github/workflows/checks.yml`); don't release from a push with a red cross.
4. Commit (`1.12.0: …`) and `git push origin main`. The iPhone check build
   runs (Actions → iOS build).

## 2. Beta: the three testing builds, from the same commit

1. `git push origin main:beta`. Because versionCode went up, GitHub builds
   the iPhone app and uploads it to TestFlight (about 10 minutes; if GitHub
   has no free Mac, Re-run, or Run workflow from beta with another Mac).
   TestFlight gives it to the internal group by itself; paste the iPhone's
   notes into "What to Test".
2. Android, from the same commit (`main` = `beta` now):
   `npm run android:bundle`, then Play Console → Closed testing → Create
   release → the AAB → Android's notes (500 characters at most).
3. The web, straight away from the same commit: `npm run deploy` updates
   wall-ette.com and the web app at /app (there is no web beta). Deploy right
   after pushing beta, before the TestFlight build reaches testers: files the
   apps read from wall-ette.com (invite links' `.well-known` files, from
   1.13.0) are then already there. Open tabs from before get "Time to
   update" with Reload.

A fix during beta: back to step 1 with versionCode + 1. Play takes each
versionCode once, and a push to beta that doesn't raise it is only a check
build, so the three stay on the same version.

## 3. Stable: release together

1. When testing is done, from what's on GitHub (local `beta` and `stable`
   branches may be old, since beta is pushed as `main:beta`):
   ```
   git fetch origin
   git push origin origin/beta:stable
   git tag -a v1.12.0 -m "1.12.0" origin/beta
   git push origin v1.12.0
   ```
2. App Store Connect: the version's page → the TestFlight build → "Manually
   release this version" → Submit for Review.
3. Play Console: promote the closed-testing release to Production, with
   Managed publishing on, so it waits for Publish.
4. When both are approved, in the same hour: Publish on Play and Release on
   the App Store. The web has had this version since beta.
5. Every update is required by itself: Android from 1.10.0 (Play's in-app
   update), the iPhone from 1.13.0 (once the App Store lists the new
   version, and only on iPhones whose iOS can install it). Only builds up to
   Android 1.9.0 need `config/app` → `androidMinVersionCode`
   (docs/PLAY_SUBMISSION.md §9).

## Checklist (copy into the release's plan)

- [ ] build.gradle version and release notes
- [ ] checks pass; main pushed; the iPhone check build is green
- [ ] beta pushed; the TestFlight build uploaded
- [ ] the Play closed-testing release (same versionCode)
- [ ] the web deployed (`npm run deploy`), right after beta
- [ ] stable pushed and tagged
- [ ] the App Store version submitted, released by hand
- [ ] the Play production release, held by Managed publishing
- [ ] Play and the App Store released together
