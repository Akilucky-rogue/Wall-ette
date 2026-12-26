# Wall-ette — Technical Specification

**Version:** 1.5.5 (versionCode 13) · **App ID:** `com.wallette.app` (Android; builds before Play and the iOS project use `com.wallet.walle`) · **Updated:** 20 November 2026
**Live web:** https://wall-ette.com · **Repo:** https://github.com/Akilucky-rogue/Wall-ette

Wall-ette is an offline-first personal finance tracker for web and Android. Users record
transactions manually or import real bank statements (PDF/Excel), and the app reconstructs a
balance-accurate ledger with local-only analytics. No ads, no analytics SDKs, no AI/API
calls — every insight is computed on the device. The phone apps send crash reports
(Crashlytics) only from devices where someone turned them on (from 1.15.2).

---

## 1. Stack at a glance

| Layer | Technology | Version |
|---|---|---|
| UI framework | React + React DOM | 19.2 |
| Language | TypeScript (strict) | 5.8 |
| Build tool | Vite (`@vitejs/plugin-react` 5.1) | 7.3 |
| Styling | Tailwind CSS + PostCSS + Autoprefixer | 3.3 / 8.4 / 10.4 |
| Native shell | Capacitor | 8.6 |
| Backend | Firebase (Auth + Firestore + Hosting) | JS SDK 11.10 |
| PDF parsing | pdfjs-dist (worker bundled locally) | 5.4 |
| Excel parsing | SheetJS `xlsx` (pinned CDN tarball) | 0.20.3 |
| QR generation | `qrcode` (TOTP enrollment) | 1.5 |
| Android toolchain | AGP 8.13 · Gradle 8.14.3 · JDK 21 (Temurin) | SDK 24 → 35 |
| Fonts | Inter (text and figures) · Manrope (headings) · Material Symbols Outlined | All from our own files (1.15.2; Google Fonts before): Inter and Manrope from `@fontsource-variable`, in the app and the website; Material Symbols cut down to the icons the code names, `assets/fonts/icons.woff2` (36 KB), made by `scripts/icon-font.py`. A new icon needs that script run again: `scripts/check-fonts.mjs` says which is missing. A saved statement carries its fonts inside (`services/statementFonts.ts`) |

Other people's software keeps its own licences: the notices are `assets/open-source/`, shown under
Account → About → Open-source software and at wall-ette.com/open-source (from 1.15.2).
`scripts/open-source.py` makes them from what's really shipped, the phones' native libraries
included, and `scripts/check-open-source.mjs` fails when a new package isn't on the list.

Dev-only: `typescript-plugin-css-modules` (typed CSS modules), `@types/*` for node/react/qrcode.

---

## 2. Frontend architecture

### 2.1 App shell & navigation
- **Single-shell state machine** — `App.tsx` switches screens via an `AppScreen` enum; no router
  library. Every screen but Home is a lazy chunk, and from 1.15.0 so are sign-in
  (loaded only when signed out) and the hosts that work in the background (the family's and
  shares' copies, a handed-over wallet), so the initial bundle stays lean (1.15.0: main
  ~730 kB, Firebase ~517 kB; largest lazy chunks: ImportStatement ~501 kB incl. parsers and
  readers, pdf.js ~459 kB, Hub ~77 kB).
- **When something fails** (1.15.2, `scripts/check-screen-failures.mjs`) — each screen,
  each part above the screens, sign-in and the app itself has an `ErrorBoundary`
  (`components/app/`), which shows what happened with Try again and tells the crash reports.
  Screens load through `lazyScreen` and `services/screenFiles.ts`: a file that won't load is
  asked for once more, and if a deploy replaced it the page reloads once for that version and
  comes back to the same screen. A failed file stays failed until its message has shown;
  swapped sooner, React's own retry loads it for ever.
- **Product page (web only)** — visitors who aren't signed in see `components/Landing.tsx`
  (hero demo in `components/landing/StatementDemo.tsx`, screenshots in `public/landing/`, all
  sample data). "Sign in" sets `#signin` and shows the Auth screen, so Back returns to the page;
  Auth gets an "About Wall·ette" link back. The Android app never shows it, and only the
  Android app plays the launch splash. Search and link-preview tags live in `index.html`
  (`public/og-image.png` is the store feature graphic).
- **Gesture navigation** — app-wide swipe handling on the shell div: horizontal swipes move
  through `TAB_ORDER` (Home → Vault → Pulse → Self); sub-screens swipe back to their
  `BACK_TARGET` parent. Scrollable/interactive elements (`.overflow-x-auto`, inputs, svg,
  canvas) are excluded. Thresholds: ≥70 px, ≤600 ms, dx > 1.5·dy.
- **Android system back** — Capacitor `backButton` listener mirrors the same map:
  sub-screen → parent, tab → Home, Home → `minimizeApp()`. An open sheet, dialog or panel
  closes first (1.5.9): each one calls `useBackHandler(open, close)` from
  `utils/backStack.ts` while it's open, and back closes the newest; one that's busy saving
  stays open and still takes the press (`scripts/check-back-button.mjs`).
- **Pages, not long scrolls** (1.5.6) — Pulse is a hub (`SpendAnalysis` with no `page`) that
  links to its own pages, `PULSE_TRENDS`, `PULSE_CATEGORIES`, `PULSE_RECURRING` and
  `PULSE_HEALTH` (Insights; the same component with `page` set); they share the month through
  `components/pulseView.ts`, a small `useSyncExternalStore` store. Everything Pulse shows comes
  from one pure analysis, `services/pulseAnalysis.ts` (§5, Pulse), drawn by `components/charts/`. Account (was Self) is a hub (who you are, sign out) with `SELF_ACCOUNT`, `SELF_ALERTS`,
  `SELF_APPEARANCE` and `SELF_ABOUT` (`Profile` with `page` set). From 1.15.0 its links are
  grouped as Your data (Accounts, Import, Export and reports, Restore from a backup),
  Settings (Account and security, Alerts, Appearance, Membership), Help (Resources, About)
  and a Danger zone (Clear all history, typed DELETE first; Delete account), drawn by
  `components/account/AccountLinks.tsx`; the top bar's Account menu shows the first three.
  `SELF_DATA` is gone: Payments from your apps and the banks set up are Import's
  (`components/import/PaymentsOption.tsx`, `components/data/BankSetups.tsx`) and stay open
  under Import's plan lock; budgets, the savings goal and the daily limit are Vault › Budget's.
  Vault (1.15.0, `components/vault/VaultTabs.tsx`) is Entries · Cash flow · Budget · Net
  worth · Review, one month shared by all (§5, The ledger); Story is one of Pulse's pages.
  All five fit a phone from 353 px with Review's count (1.15.2: 12 px labels under
  375 px); on narrower ones and with large text the pill scrolls. Resources (1.13.0, `components/account/Resources.tsx`): `SELF_RESOURCES` lists the
  website's guides but its calculators (those are Home → Calculate), and `SELF_RESOURCE` shows
  the one chosen (`chooseResource` in `services/resources.ts`): a bank's statement steps with
  Import, the payment codes or money terms with a search, or the monthly budget sheet saved
  through `utils/exportFile.ts`. The steps, terms and sheet are the website's
  (`site/src/components/resources/catalog.ts`), kept the same by `scripts/check-resources.mjs`. Home opens `LEFT_TO_SPEND` (§5); the 12-month balance chart moved from Home to
  Story (`components/home/BalanceTrend.tsx`, ending at the story's month; Story is Pulse's
  from 1.15.0).
  `components/app/Navigation.tsx` lists the screens each tab owns, so a page keeps its tab lit. The screen container is keyed by screen and plays a
  motion-safe entrance: deeper pages slide in from the right, Back slides the other way, tabs
  rise into place (`motionFor` in `App.tsx`; tailwind `page-in`, `page-back`, `tab-in`).
- **Splash & lock flow** — cold start on native boots into `SecurityLock` (biometric prompt)
  before the app renders; 15-minute inactivity re-locks the session, and so does leaving the
  app: straight away, or once it has been in the background for the wait chosen in Self →
  Account ("Lock after you leave": 15 s, 30 s, 1, 2 or 5 minutes; five minutes is the most).
  The wait is per device and account (`utils/lockAfter.ts`, like biometric unlock); `App.tsx`
  checks the time away on return, since timers can sleep in the background. The test build
  also offers Never and starts there, its old behaviour.
  On the web the 15-minute lock is kept (1.15.2, `services/webLock.ts`,
  `scripts/check-web-lock.mjs`), so a refresh doesn't open it: `walletLocked_<uid>` goes in
  `personal()` (below, Whose computer) as the app locks, for this tab, or on their own
  computer for new tabs and the next start too. Unlocking, signing in (the website's goes
  through `openApp`) and signing out remove it, and a tab in use undoes the lock of one left
  idle. The 15 minutes go by the clock there, because timers wait while a computer sleeps.
  On a computer that isn't theirs the tab keeps the time they run out, so a page the browser
  dropped meanwhile (phones do) comes back locked. Opening the app again on their own
  computer doesn't lock it by itself.

### 2.2 Theme engine (`utils/theme.ts`)
- Every color in the app resolves through **CSS variables** set on `<html>`:
  - `--c-*` channel triplets (`r g b`) feed Tailwind via `rgb(var(--c-x) / <alpha-value>)` —
    the entire utility palette (including remapped `white` and the `gray` scale) follows the theme;
  - `--*` hex aliases feed inline SVG/chart colors (`stroke="var(--sage)"`).
- **Six themes:** Sage (default), Midnight (dark, sage-green accents), Teal, Terracotta,
  Slate, Techie (dark terminal-green), and Custom — a user-picked accent + light/dark base, derived at runtime with color-mix math.
- **Auto mode** follows `prefers-color-scheme` (light → Sage, dark → Midnight) with a live
  media-query listener. Choice persists per device in `localStorage`.
- Native side: on every Android version the page draws behind both system bars, so they
  show the theme color (see §6, Windowing); Capacitor's `SystemBars` sets their icon colors
  per theme. With a WebView older than 140, Capacitor pads the page instead and the bars
  stay cream with dark icons. A `theme-color` meta keeps browser chrome in sync on web.
- **Depth** (1.5.6) — one light source, above. `applyPalette` also sets `--shadow-rgb` (a warm
  shadow tone; black on dark themes), `--edge-hi` (a top-edge highlight), `--card-top`/
  `--card-bottom` (cards are a touch lighter at the top) and the wallet colours. Tailwind's
  `shadow-soft`, `shadow-raised`, `shadow-float` and `shadow-pressed` read them; tapping a card
  presses it in. `styles.css` adds `.icon-fill` (filled symbols), `.wallet` (Home's balance: a
  stitched card with a fine weave, `.wallet-pocket`, `.wallet-emboss`) and `.receipt` (a
  zigzag torn edge made with a mask; its shadow is a `drop-shadow` on `.receipt-lift`).
  Every screen uses the same page header (a back arrow, the title on the left) and opens with
  one wallet card for its key figure (`components/ui/Denim.tsx`); card labels are Wall-ette's
  small caps (`BUDGETS · NOVEMBER`); hairlines, dividers and switch tracks use the ink colour at
  low opacity (`border-premium-charcoal/[0.08]`), so they show on dark themes too. The dock keeps
  its sprout and lotus, and data screens their leaves, rangoli, diya and potted plant.
  `docs/DESIGN_SYSTEM.md` has the tokens, components, layouts and the 1.5.6 audit.
- **Charts** (1.5.6) — `--viz-in` (teal), `--viz-out` (clay) and its steps are the same in every
  theme, validated for colour blindness and contrast in light and dark. `components/charts/kit.tsx`
  gives each chart a card with a legend, a tooltip on hover, tap or keyboard focus, and a
  Numbers switch that shows the same figures as a table.
- **Wide screens** (1.5.6) — from 1024px the dock gives way to a rail on the left (logo, the four
  tabs, Add an entry, Import a statement); `App.tsx` pads the content for it and screens lay out
  on 12-column grids (Home and Pulse up to 1152px, forms and settings 672–768px).
- Deliberately theme-independent: mascot, splash art, exported statement HTML, and the
  shareable Wrapped card (brand-stable artifacts).

### 2.3 State management
Plain React context — no Redux/Zustand.
- **`AuthContext`** — Firebase Auth session state. `services/firebase.ts` starts Auth with
  `initializeAuth`: on Android/iOS with IndexedDB, then localStorage, and no popup/redirect
  helper, since the apps sign in with a password and TOTP or the phone's own sheets; on the
  web as `getAuth` would, for the tab only unless the computer is their own (see "Whose
  computer", below), with the helper made to wait (from 1.15.2, "When the web loads Google's
  sign-in script", §8). Left to itself the helper loads `apis.google.com/js/api.js` and an
  auth iframe before Firebase reports the signed-in user, which held start-up on a bad
  connection.
  **Sign in with Google** (`services/googleSignIn.ts`): on Android, Android's account picker
  (Credential Manager, through `@capgo/capacitor-social-login`, built with Google only) returns
  an ID token for the project's web client and Firebase signs in with
  `signInWithCredential`; on the web, `signInWithPopup`, through `authDomain: "wall-ette.com"`
  (Firebase Hosting's custom domain for the project, so the popup's handler is
  `wall-ette.com/__/auth/handler`, an authorized redirect URI on the web client, and not the
  project's firebaseapp.com address). On iPhone (from 1.12.0), the same plugin with the app's
  iOS client, shown only beside Sign in with Apple. **Sign in with Apple**
  (`services/appleSignIn.ts`, from 1.12.0, iPhone and web, never Android): Apple's sheet on
  iPhone, with a random nonce whose SHA-256 Apple puts in the identity token, then
  `signInWithCredential`; Firebase's popup on the web. `services/socialLogin.ts` holds the
  plugin and where each way is offered (`APPLE_SIGN_IN_ON`, `GOOGLE_IOS_CLIENT_ID`). A first
  Google or Apple sign-in creates the account and records the terms consent the note beside
  the buttons asks for (`termsAcceptedVia`). From the 3 Dec 2026 review, signing up (email,
  Google or Apple; app and website) also confirms the person is 18 or over
  (`users/{uid}.ageConfirmed: 'adult'`), except with a hand-over link waiting
  (`'at-handover'`): taking the wallet settles it (`'adult'` or `'child'`, see Profiles you
  manage). The lock screen, two-factor sign-in, Change
  password and Delete account follow the account's providers (password, Google, Apple).
  Deleting an account with Apple confirms with Apple and revokes Wall·ette's Apple token
  through Firebase first (Guideline 5.1.1(v)). Setup outside the code:
  docs/PLAY_SUBMISSION.md §5a (Google) and docs/IOS.md (Apple, Google on iPhone).
  Signing out and account deletion go
  through `services/session.ts`, which also removes the user's data from the device: the
  mirror in the browser's storage (keys ending in `_<uid>`) and Firestore's offline cache, then
  reloads. On sign-out the cache is only cleared once unsynced changes reach the cloud
  (up to 4 s); offline, it stays so they sync at the next sign-in.
- **Whose computer** (1.15.2, `services/thisComputer.ts`, `services/browserCopies.ts`,
  `scripts/check-this-computer.mjs`) — the web app keeps nothing on a computer until the
  person says it's their own (`components/app/OwnComputer.tsx`, asked once signed in, above
  the bottom bar). `KEEPING` is decided as the app starts, because Firestore's cache is:
  - `own`: the sign-in and the mirror (`personal()`) in `localStorage`, and Firestore's cache
    in IndexedDB. The phone apps always are, with the sign-in in IndexedDB.
  - `nothing`: the sign-in and the mirror in `sessionStorage`, Firestore's cache in memory.
    Closing the tab with changes still on their way asks first (`changesOnTheWay`).
    After that nobody can open them in the browser, but Chrome can keep traces in its own
    `Session Storage` files for a while (tested 25 Dec 2026; Firefox and WebKit left none), so
    the app and the policies say the wallet goes with the tab, not that nothing stays.
  - `waiting`: a copy an earlier version left. It's removed before the app starts, which then
    starts again as `nothing`; a cache holding changes the cloud never got (its `mutations`
    store) stays for a week at most, for the next sign-in to send them.

  Browsers reopen a closed tab with its `sessionStorage`, so `startTab()` runs before the
  sign-in is read and empties a tab that was closed: opened as if by Back (`back_forward`,
  in Chrome, Edge and Firefox), more than 2 s after its last page went. The website's sign-in
  and Sign out follow the same rules, from the same file word for word
  (`site/src/lib/browser-copies.ts`).
- **`WalletContext`** — transactions, opening balance (+ `openingBalanceAsOf` anchor),
  budgets, savings goal, daily spend limit, currency. Money is always saved in rupees; from
  1.5.6 amounts can be shown in any currency the rate feed knows (`utils/currencyUtils.ts`,
  Intl formatting with each currency's own decimals, rates cached as `fxRates_v2`). Anything
  typed (a new entry, an edit, a budget, the daily limit, the savings goal, Vault's amount
  filter) is in the shown currency and saved with `toBase` to the paisa; inputs show saved
  rupees with `toShown`, to the decimals the currency can hold (`inputDigits`: whole yen,
  won, rupiah and dong). An entry typed in another currency also keeps `typedAmount` and
  `typedCurrency`, so it reads back exactly as typed while shown in that currency
  (`formatEntry`). New entry builds the entry with `entryFromForm` (utils/entryAmount.ts)
  and saves once per tap (`scripts/check-entry.mjs`, `scripts/check-currency.mjs`). Every
  change to the list builds on the newest list (`listRef`), so two changes in a row can't
  undo each other. Includes batched bulk ops
  (`deleteTransactions` via Firestore `writeBatch` chunks) and an instant, optimistic
  `clearAllTransactions` (local state clears immediately; cloud deletion continues in the
  background).
- **Cloud writes** (audit M4) — every change, settings included, goes to Firestore whether
  online or not (settings used to skip the cloud offline and lose the change at the next
  sync), and also while the listeners have fallen back to the device's mirror. An
  import hands Firestore all its 500-row batches at once, so its offline queue holds the
  whole statement across restarts. Writes go through `services/cloudSaves.ts`, which keeps
  each one the server refuses (rules, daily quota) for `CloudSaveBanner`: "N changes didn't
  save", with Try again and Dismiss. Firestore has already undone a refused change on the
  device. A refusal of a write queued in an earlier session has no promise left to catch,
  so it's undone without the banner. Edits write the whole entry, so a retry also works
  for an entry the cloud never had. Each refusal also goes to Crashlytics as its kind and
  error code (`onRefused`, wired in `index.tsx`). Tests: `scripts/check-cloud-saves.mjs`.
- **Crash reports** (1.5.5) — Firebase Crashlytics on Android. The native SDK reports app
  crashes; `services/crashReports.ts` adds WebView errors (uncaught errors, unhandled
  rejections) and handled problems, with screen names as breadcrumbs. Messages pass
  through `services/crashFormat.ts`, which masks emails, ids and any number that could be
  an amount or an account or reference number; no user id is set. At most 20 reports a
  session, each once. Off until someone turns them on, from 1.15.2 (on from the start before):
  Account → Account and security → Crash reports (`localStorage` `crashReports` is `on`, plus
  `setEnabled` and `deleteUnsentReports`). The native default is off too
  (`firebase_crashlytics_collection_enabled` in the manifest,
  `FirebaseCrashlyticsCollectionEnabled` in Info.plist), so a crash before the web code runs
  isn't sent, and each start while off deletes what the SDK kept. Web builds send nothing. JS
  frames point into the minified bundle; the version code says which build. Turning reports on
  first deletes whatever the SDK kept while they were off.
  From 1.13.0 the iPhone app too, when the cloud build has the `IOS_GOOGLE_SERVICE_INFO`
  secret: the workflow writes `GoogleService-Info.plist`, an Xcode build phase copies it
  into the app, the web code is built with `__IOS_CRASH_REPORTS__`, and the build steps
  check the two agree (Crashlytics stops an iOS app called without Firebase set up). The
  plugin starts Firebase itself; native symbols are uploaded after an upload's archive.
  Without the secret the iPhone app sends nothing and hides the switch (docs/IOS.md).
  Tests: `scripts/check-crash-reports.mjs`.
- **Lost WebView renderer** — when the renderer crashes or Android kills it for memory,
  Chromium kills the app unless someone handles it, and Crashlytics never sees that.
  `MainActivity` handles it: reports a `RendererGone` non-fatal, takes the dead WebView out
  and recreates the activity (it opens locked, as after a restart). A second loss within 30
  seconds lets the app close, so a renderer that dies on load can't loop.
- Device-local prefs (theme, biometric opt-in, banner dismissals) live in `localStorage`; on
  the web, a person's own (set-up's step, the profile on show, seen notifications) go where
  `personal()` says.

---

## 3. Backend (Firebase project `wall-e-7a113`)

| Service | Use |
|---|---|
| **Authentication** | Email/password sign-in (Identity Platform). Email enumeration protection is **off** (20 Nov 2026), so Forgot Password can say when no account uses an address; sign-up already revealed that. Password policy, enforced by Firebase: 8+ characters with upper and lower case, a number and a symbol, for new passwords only (existing ones still sign in). Reset emails come from `noreply@wall-e-7a113.firebaseapp.com` through Firebase's own page. Two-factor sign-in with an authenticator app (TOTP) is on from 1.8.0: TOTP switched on in Identity Platform's MFA settings (29 Nov 2026, 5 adjacent intervals; SMS stays off in the app), set up from Self → Account (`components/account/TwoFactorSheet.tsx`, `services/mfa.ts`: a verified email and a recent sign-in first, then a QR code or the key, then a code). No backup codes: someone who loses their authenticator app writes from the account's email and the owner removes the factor (`scripts/mfa-admin.mjs`). The Auth emulator doesn't do TOTP. |
| **Firestore** | The database `mumbai`, in Google's Mumbai region (asia-south1), from 1.15.2 (see "In Mumbai" below). Per-user data under `users/{uid}` (entries, settings, security log, consent record; from 1.9.0 the wallets of profiles you manage, `users/{uid}/profiles/{pid}`, laid out the same way; from 1.10.0 bank set-ups, `users/{uid}/bankProfiles/{id}`: how to read a bank's statements that Wall-ette can't read yet, layout only). Shared: Hub's (Splitz's) `hubGroups/` (1.7.0; from the 3 Dec 2026 review each group also has `repeats/`, costs it shares every month, and `nudges/`, reminders to settle up: docs/PLAN_REVIEW_3DEC.md) and from 1.9.0 `families/{id}` with `members/` and `months/` (what each member shares; see Family below; from 1.10.0 the family document's `budgets`, category → paise, set by its owner); from 1.13.0 `shares/{id}` with `data/` (the copy its owner's device writes) and `questions/`, and the owner's `users/{uid}/shareLog` and `shareKeys` (see Shared below); from 1.13.0 too a business profile's `invoices/` and `handovers/{code}` (see Profiles you manage below). From 1.6.0 a wallet's entries live in one document per month, `months/{YYYY-MM}` (see "Entries stored by month" in §5); up to 1.5.9 each entry was its own document in `transactions`. `persistentLocalCache` gives offline-first behavior with automatic sync. |
| **Security rules** | `firestore.rules` — strict per-UID isolation; a user can only read/write their own subtree. Month documents must have a month id and only an `entries` map; once a wallet's settings say `entriesIn: 'moving'` or `'months'`, nothing can be added to or changed in its old `transactions` (read and delete stay open for the move). `firestore.indexes.json` leaves `months.entries` unindexed. Security log entries can be created and deleted by their owner (so account deletion erases them) but never edited. Families (1.9.0): members read the family; each account changes only its own member and its profiles' (name, share, first month) and writes only their months, at the level and from the month chosen; joining, removing, leaving and invites are the server's (`scripts/check-family-rules.mjs`, `check-profile-rules.mjs`). Shares (1.13.0): made, changed, opened and ended by the server only; the copy written by its owner only, at the share's level and within its months, in shape; read by its owner and, until its end, the one person who opened its link, who asks questions the owner answers; the owner's record and account keys read by the owner only (`scripts/check-shared-rules.mjs`). Profiles (1.13.0): a type's details only (`profileShape`); a business's invoices in shape (`invoiceShape`); hand-over links read by the account that made them, written by the server only. One shared read-only document, `config/app` (signed-in `get` only, edited in the console; `config/message` is the other, readable by anyone: see "Closing everything" below), holds app switches such as `androidMinVersionCode`, `plansLive` and, from the 3 Dec 2026 review, `childAccounts` (a parent can hand a child's wallet over to the child's own account). |
| **Hosting** | Serves `dist/` as an SPA (`** → /index.html` rewrite). The self-hosted APK at `/downloads/wall-ette.apk` was removed on 19 Nov 2026. |
| **Cloud Functions** (from 1.6.0; deployed 28 Nov 2026, dormant while plans are off) | `functions/` (Node 22, asia-south1, beside the database, from 1.15.2; us-central1 before), the paid plans' server; see "Paid plans" below. The project is on the Blaze plan. From 1.7.0 Hub's and from 1.9.0 the family's (deployed 30 Nov 2026): `familyInvite`, `familyInvitePeek`, `familyJoin`, `familyRevokeInvite`, `familyLeave`, `familyRemove`, and on deletion `forgetFamily`, `forgetProfiles`, `forgetProfileInFamily` (`functions/src/family.ts`; `scripts/check-family.mjs`, `check-family-server.mjs`). Hub's `forgetHub` takes a deleted account out of every group; from 1.15.2 the ones it had left too, found by their member with the `members.uid` collection-group index in `firestore.indexes.json` (`functions/src/hub.ts`; `scripts/check-hub-server.mjs`, `check-hub-invites.mjs`). From 1.13.0 Shared's: `shareCreate`, `shareChange`, `shareRelink`, `shareInvitePeek`, `shareAccept`, `shareStop`, `tidyShares` (daily 05:30 IST) and `forgetShares` (`functions/src/shared.ts`; `scripts/check-shared.mjs`, `check-shared-server.mjs`); and handing a profile over: `handoverCreate`, `handoverCancel`, `handoverPeek`, `handoverAccept` (`functions/src/handover.ts`; `scripts/check-handover.mjs`, `check-handover-server.mjs`). |

### In Mumbai (from 1.15.2)

Until 1.15.2 the data was in the database Firebase calls `(default)`, in the US (nam5), and
the functions in us-central1. A database can't change place, so there's a second one:

- **One name everywhere:** the database `mumbai` and the region `asia-south1`, in
  `services/firebaseConfig.ts` (the app and `background/capture.ts`), `functions/src/place.ts`
  (the server and `scripts/plans-admin.mjs`), `site/src/lib/firebase.ts` and `firebase.json`.
  `scripts/check-database-place.mjs` runs each piece to see that it uses them. `firebase.json`
  names the region too: without it, `firebase deploy` makes a missing database in the US.
- **The copy:** `scripts/move-database.mjs` (`copy`, `compare`). It only reads the old database,
  brings what's new or changed there each time it runs, and never undoes what was done in
  Mumbai since. `scripts/check-move-database.mjs` proves it between two emulated databases.
- **The first start after the update** (`services/moveHome.ts`, its order in
  `services/moveHomeRules.ts`; held by `context/AuthContext.tsx`). The new database has its own
  offline copy, so changes an earlier version left in the old one (added offline, then the app
  updated) are read from it and saved to Mumbai as that version wrote them. A phone also waits
  until its wallet has arrived, and says so if it's offline or the wallet isn't there yet
  (`components/app/WalletMoving.tsx`): an empty copy would look like an empty wallet.
  `scripts/check-move-home.mjs`.
- **Still outside India:** Firebase Authentication (the US only), Crashlytics and Hosting
  (Google's locations worldwide). The privacy policy says so.

### Closing everything, and a message to members (from 1.15.2)

For the day members' data may be leaking: docs/DATA_LEAK.md, `scripts/emergency.mjs`.

- **`config/message`** holds both, written by the owner only and readable before signing in:
  `closed`, and `id`, `title`, `text`, `at` for a message to everyone. A message to some members is
  in their own `users/{uid}.message`; what each has been shown, in `users/{uid}.messageSeen`.
- **Closed:** `firestore.closed.rules` in place of `firestore.rules`; every function the app calls is
  made with `functions/src/closed.ts`'s `onCall`, which looks at the switch at most every ten
  seconds; the nightly jobs wait. The app follows `config/message` from its start
  (`services/notices.ts` `watchMessage`) and shows only `components/app/ClosedForNow.tsx`, on the
  server's own word, never a kept copy's. When it opens, `startAfresh` (`services/session.ts`) sends
  what was refused meanwhile, then starts the app again.
- **A message** opens by itself before the other notices, once each (`NoticeSheets.tsx`
  `MessageSheet`), for those who had joined when it was sent, and stays in the bell until it's taken
  back.
- Checks: `scripts/check-emergency.mjs` (the tool, the rules and the server on the emulators, and
  the requests to Google against a stand-in), `check-notices.mjs`, `check-cloud-saves.mjs`.

External network calls are limited to: Firebase, `exchangerate-api.com`
(public FX rates for the currency selector), on iPhone Apple's App Store lookup (`itunes.apple.com`, the update check, from 1.13.0) and the App Store's in-app purchase (StoreKit, once plans are on, from 1.15.1) and, on Android, Google Play's update check,
Google Play billing (once plans are on) and Firebase Crashlytics' crash reports, from devices
where someone turned them on (on iPhone when its build has Firebase's file).

### Plans: Free, Essential and Plus (paid plans from 1.6.0, switched off)

The terms are wall-ette.com's (`site/src/lib/plans.ts`); `scripts/check-plans.mjs` keeps the
app's and the server's copies equal to them. From the owner's decisions of 21 Dec 2026 ("Plan
Free, Essential and Plus" in the project) and 25 Dec 2026: Free for ever, Essential ₹69 a month
or ₹699 a year, Plus ₹89 or ₹999, each feature's plan as the project's feature map has it. People
who joined before the day paid plans start have Plus at ₹0 for three months from that day, with
no payment details and no renewal. With plans on, a member without a paid plan is on Free:
entries, imports of one bank account and payments from apps go on, and nothing is ever deleted;
what's past a plan's limits stays readable.

| Part | What it does |
|---|---|
| `services/planRules.ts` | Pure rules shared by the screens and checks: prices, `EARLY_PLAN` and `EARLY_MONTHS`, `startTerms` (what someone agrees to when they start: when they're charged, under the price, and how it renews, under the button), the free month, the stores' products (Play's `essential`/`plus` with base plans; the App Store's `essential_monthly` and so on, from 1.15.1), `billedOf` and `storeOf` (what a store bills a member for, under a plan they were given too) and the stores' wording, `planNow` (the next gift, or the billed plan, takes over on its day by itself), `accessOf` (open, plus, essential, free), `PLAN_LIMITS` (Free: 1 bank account, no cards or wallets, 3 months, 3 category limits, 3 shares; Essential: 2 bank accounts, 2 cards, 2 wallets, 12 months; Plus: every one, 10 shares, 5 profiles), `FEATURE_PLAN` (each feature's cheapest plan) and `opens`, `limitsFor` (`historyStart`, `keptAccounts`: the accounts and cards with the earliest statements), `editable`, `takesAccount`, `nextPlanFor`, `changeOf` (each change's Play replacement mode; the App Store's group ranking gives the same), code formats. |
| `services/noticeRules.ts`, `services/notices.ts` | From 1.15.2: the notice of the day paid plans start and new terms to accept. The owner sets two days in `config/app` as text (`plansStartOn`, `termsVersion`; docs/PLAY_SUBMISSION.md §5c); a slip or no field shows nothing. `earlyUntil`: until when Plus is free for a member who joined before that day, by India's calendar as the server counts it, from the join date on their account. What a member was shown and accepted is in `users/{uid}`: `plansNotice`, `termsVersion`, `termsAcceptedAt`, `termsAcceptedBy` (a child's account: its parent or guardian) and `termsBefore`, the acceptances before. Until new terms are accepted, New entry, Import and the plans ask first (`components/app/AfterTerms.tsx`). `useNotices().child` also says a child's account to the plans, Shared and Family. Screens: `components/account/NoticeSheets.tsx`; checks: `scripts/check-notices.mjs`. |
| `services/plan.ts` | `watchPlan(uid)` reads `config/app.plansLive`, `planTesters/{uid}` and follows `entitlements/{uid}`; `usePlan()`, `useLimits()`. Until the plan is read with plans on, nothing locks. Test builds: Self → About → Preview a plan. |
| `services/billing.ts` | `@capgo/native-purchases`: Google Play Billing on Android, the App Store (StoreKit 2) on iPhone from 1.15.1 (`billingStore()`). Offers (the free time in the store's own words: 30 days on Google Play, 1 month on the App Store), buying with the free month or a change, restore, the store's subscriptions page. Every Play purchase goes to `verifyPlayPurchase`, which acknowledges it; every App Store purchase to `verifyApplePurchase` as StoreKit's signed transaction, finished by the app only after the check (`autoFinishTransactions: false` in `capacitor.config.ts`). On iPhone, StoreKit's updates (renewals, purchases outside the app) are followed once plans are on. A plan billed by one store isn't bought again in the other. The stores' screens don't trigger the app lock (`utils/externalFlow.ts`). `scripts/check-billing.mjs`. |
| Screens | `PlansSheet` (opens on monthly and on Essential, unless a lock or the member's plan says otherwise; Free, then monthly/yearly, Essential/Plus, what a year costs both ways; above the button what the chosen plan costs, the largest figure on the sheet, with the free month and the first charge's day under it; the terms of the change in the store's words; on iPhone Apple's renewal terms; Terms of Use and privacy links in both apps; nothing to buy while Plus is theirs for nothing, `planWords.ts` `freePlusUntil`), `PlanLock` (each lock names the cheapest plan that opens it and its price; `lockInfo`) and `PlanGate` (Trends), `YourPlan` (Self → Your plan: status, invite code, codes, students, help; codes and students not on iPhone, Apple's guideline 3.1.1), read-only entries in Vault and accounts in Accounts, Pulse's 12 months, the import's account and older-rows checks, bell notes (free month ending from day 25, a yearly plan a week before it renews, a failed payment, a plan that won't renew, an early member's Plus ending; bills due and price rises only where Recurring is open). |
| Server (`functions/src`) | `verifyPlayPurchase`, `refreshPlan` (Play, and the App Store with its key), `playNotifications` (Pub/Sub `play-billing`); from 1.15.1 `verifyApplePurchase` and `appleNotifications` (App Store Server Notifications v2), with Apple's signatures checked back to Apple Root CA - G3 (`apple.ts`, `appleVerify.ts`; `scripts/check-apple-server.mjs`; set-up in docs/IOS.md); `myInviteCode`, `redeemCode`, `studentEmailStart`/`studentEmailConfirm`/`studentReview`, `referralRewards` (daily 06:30 IST; from 1.15.2 it first gives everyone who joined before `config/app.plansStartOn` their three months of Plus, from the night that day is set until a week after it, `grants.ts` `earlyGrant`; plan testers get theirs once plans are on, an account marked `review` never), `tidyStudentChecks` (daily 04:30 IST: unused student codes and their emails go after a day), `forgetPlan` (account deletion). Grants (`play`, `apple`, `gift-<code>`, `student`, `reward-<which>`, `early`, `web`) are summed up into `entitlements/{uid}`: Plus over Essential, then the later end, with what comes after it (`next`) and what a store bills under it (`billed`). A plan that was given ends on its day, with none of the slack a store's renewal gets (`planNow` in the app, `tierOf` here); the app then asks `refreshPlan`, which adds up the rest again. **Gifts and friends' months take turns** (`grants.ts` `settle`, run whenever a grant is saved), so none of one is lost: one after another, Plus first; never beside a plan they pay for (no day yet while the store renews it, its last day once it's cancelled, at once when it ends); after the three months for joining early and after student access, which have a last day of their own; one that stops keeps what it had left (`leftMs`). A gift code has a last day (`GIFT_CODE_MONTHS`, 12 months by default) and can be switched off (`codes/{code}.offAt`). A referral month goes to the Play subscription (deferral) or the App Store subscription (renewal-date extension, with the key), else as a grant. |
| Firestore | Owner-read only: `entitlements/{uid}` and `grants/`, `referrals/{uid}`, `planTesters/{uid}`. Server only: `codes`, `playTokens`, `appleTransactions` (from 1.15.1), `config/apple`, `studentChecks`, `studentEmails` (hashes), `studentRequests`, `mail`. Nothing about a plan is written from the app (`scripts/check-plan-rules.mjs`). |
| Owner's tool | `scripts/plans-admin.mjs`: a gift order's codes (made, listed, sent again, switched off, a misused one's plan ended), institution codes, approving a student review, a plan at ₹0 by hand, plan testers (`--review` for the stores' reviewers' account), a member's grants, `config/apple`. |

**Selling plans plainly** (from 1.15.2; `scripts/check-plans.mjs` and `check-iphone-words.mjs` hold
the app and the website to it):
- wherever the free month is offered, so is what it asks for: payment details;
- the price shown is the whole price, gifts included, and nothing is added on top;
- on the plans sheet the price that will be billed is the largest figure, right above the button. The
  free month is under it, smaller, and never on the button (Apple asks for the first, guideline 3.1.2);
- nothing is promised that isn't there: a feature joins the plan table when it ships, and the
  monthly email's form says that the first one is still to come;
- closing an offer is as easy as taking it, and a plan can be cancelled from where its member is
  (`YourPlan`: the store's own page, by link when another store bills it. An iPhone has no link to
  Google Play);
- whoever types a gift's code while a store bills them is told that the gift waits and that the
  store goes on charging until they cancel there; Membership says so for as long as it's true;
- the store's next charge is reminded of before it comes: the free month's first, six days before,
  and a yearly plan's renewal, a week before (`services/notifications.ts` `nextCharge`), in the
  bell and on the phone.

**Who makes it, and how to reach them** (from 1.15.2): the maker, the email address, the phone
number with its hours, the office address, and what "Backed by SERNET" means (SERNET's full
legal name, what it does and what it doesn't) are written out once in the app (`utils/site.ts`)
and once on the website (`site/src/lib/site.ts`); `scripts/check-who-we-are.mjs` holds the two
together. The app shows them in Account → About. The website shows them on Contact, About, the
Grievance page and at the end of every policy, SERNET's line at the foot of every page, and the
address in what search engines and AI assistants read (`site/src/test/who-we-are.test.tsx`).

**Banks are named, not drawn** (from 1.15.2): the home and features pages say whose statements
Wall·ette reads by name, with no bank's logo (`site/src/test/banks.test.tsx`).

Statement files never leave the device.

**Consent gate** — new registrations must accept Terms & Privacy (from 1.15.2 the version the website shows, `config/app.termsVersion`, or `TERMS_VERSION` in `services/noticeRules.ts` while that isn't set: `2026-12-25`; `2026-12-03` from 1.15.0; `2026-12-02` from 1.13.0: Shared; `2026-12-01` from 1.10.0; `2026-11-30` from 1.9.0: the family and profiles; `2026-11-29` from 1.7.0);
acceptance is recorded with a server timestamp for auditability. Existing members are asked only when the owner sets
`config/app.termsVersion` (from 1.15.2; the notices' row above).

---

## 4. Statement import engine

The heart of the app. Rule-based and deterministic — no AI, no network.

- **Banks** — IDFC FIRST (PDF and Excel), HDFC (Excel), and PDFs from Kotak Mahindra,
  Saraswat Co-operative, Union Bank of India and State Bank of India, each read in its own
  layout and checked to the paisa: every row against the running balance, and the bank's
  printed totals and closing balance where it prints them (Union Bank prints none).
  Any other bank is set up once as your own bank (Excel and CSV from 1.10.0, PDF from
  1.11.0; see below); a PDF with no table to set up goes through a generic reader that
  follows the running balance.
- **Opened from another app** (from 1.13.0, `services/incomingStatement.ts`) — on the
  iPhone, Info.plist's document types make Files, Mail and WhatsApp offer Wall-ette for
  PDF, Excel and CSV; iOS copies the file into Documents/Inbox and @capacitor/app passes its
  file:// address (getLaunchUrl, appUrlOpen). On Android, Open with (VIEW, content
  addresses) and Share (SEND) for the same types: `IncomingStatement.java` copies the file
  into the cache, off the intent so Capacitor doesn't read it as a link, and
  `PaymentAlertsPlugin.takeStatement` hands its address over. The statement waits for
  sign-in and the lock (`App.tsx`), the import screen takes it as if chosen there
  (`useImport` `startWithFile`), and the copy is deleted once read. 25 MB at most.
- **Your own bank** (`services/bankProfile.ts`, `docs/PLAN_YOUR_BANK.md`) — a statement the
  built-in readers don't know becomes a sheet: an Excel or CSV file as it is, a PDF through
  `services/pdfGrid.ts` (1.11.0): pdf.js's pieces of text at one height make a line, each
  line a row; the heading row's words (with a second heading line, "Withdrawal" over
  "Amount") give the columns, whose edges sit in the widest gap the table's rows don't cross
  (`columnBounds`), and every line below is cut into them; a line with no date or amount
  joins the row it belongs to, above or below by the widest gap; page furniture (text
  repeated at one height across pages, the repeated heading and what's above it, notes)
  is blanked, never removed, so row numbers hold. The person confirms the heading row and
  the columns (guessed), every row is proved against the running balance, and only the
  layout is saved (`users/{uid}/bankProfiles`); the next statement whose heading row
  matches is read with no questions (`matchProfile`, `matchPdfProfile`). Checks:
  `scripts/check-bank-profile.mjs`, `scripts/check-pdf-grid.mjs`.
- **Days and amounts** (`services/statementValues.ts`, from 1.13.0) — every reader takes the
  month names (`monthNumber`), the day rules (`isoDay` for a real day; `rowDay` for a PDF
  row's day, which lets an impossible day through so Import counts the row as unreadable),
  reading a date from text (`readDateText`, day first unless a set-up says month first)
  and IDFC FIRST's plain amounts (`plainAmount`) from here; before, each reader kept its own
  copy. Two-digit years are 2000s everywhere.
- **PDF path** (`services/idfcParser.ts`, `parseStatementPdf`) — pdf.js text items carry x/y
  coordinates. The account's own IFSC, by its label, picks the bank (a name in a narration
  can't); `services/bankPdfLayouts.ts` holds the four other banks' layouts: the date format,
  where the narration sits (Union and SBI print lines above the date as well as below), how
  amounts are written ("99.00(Dr)", "25122 CR"), how lines wrap, and where the totals are.
  There, the running balance alone decides money in or out, and newest-first statements are
  read in date order. IDFC FIRST keeps its column parser: header label midpoints define
  column intervals, wrapped description lines are re-glued, and each row's type is verified
  against the balance. Password-locked PDFs (usual for statements sent by email) ask for
  their password, which stays in memory; a PDF with no text (Print to PDF, scans) says how to
  get a usable one.
- **Excel path** (`services/IDFCBankParser.ts`) — SheetJS rows. The table is found by its
  column names (IDFC FIRST's "Transaction Date … Debit | Credit | Balance", HDFC's
  "Date | Narration … Withdrawal Amt. | Deposit Amt. | Closing Balance") and the summary by
  its labels, above or below the table. Dates are read day-first ("01/02/26" is 1 February)
  as local dates (`toLocalISO`, avoiding the UTC date-shift bug class), and the running
  balance is checked row by row.
- **Narrations** (`services/narration.ts`) — fields split on "/" (IDFC FIRST, Kotak, SBI,
  Union, Saraswat), ":" (some IMPS and ACH rows) or "-" (HDFC), with "MB/" and "IB/" channel
  prefixes dropped, for the payee (`services/spend.ts`) and the bank reference below.
- **Known shops** (`services/brands.ts`, 1.10.0) — about 240 public brands, apps and billers
  with their companies and UPI IDs ("Hardcastle Restaurants" is McDonald's, "BigTree" is
  BookMyShow, "kiranakart" is Zepto). A row no rule of `categorize.ts` files goes in its
  brand's category before falling back to Transfer Out, and the brand's name is shown
  (`prettyMerchant`). Read from the payee field and the UPI ID only, never a note typed after
  them. IDFC FIRST cuts a UPI payee to 8 characters and its UPI ID to 7 ("MC DONAL",
  "bookmys"): a cut name matches the brand it can only be the start of, and a cut UPI ID only
  when the payee was cut too, so a person whose whole name is shown ("TANISHQ") is never taken
  for a shop. Payment apps (Google Pay, PhonePe, Paytm) name no shop. Money in from a known
  shop is a refund; a company's NACH credit, "FINDIV"/"INT DIV" and a life insurer's payout
  are investment returns; "UPI/REV", "UPI-REV" and "CREDIT ADJUSTMENT" are refunds.
- **Checks** — `scripts/check-bank-statements.mjs` (made-up statements in every layout) and
  `scripts/verify-statements.mjs <folder>` (real statements, to the paisa, each row's balance
  following from the one before; a bank that prints no totals is checked by its running
  balance; counts only, with the share of rows filed in a category of their own and the share
  shown by a known name).
- **Order-independent correctness** — statements can be imported in *any* order:
  - one key per transaction (`services/statementImport.ts`, audit L1–L3): the bank's
    reference from the narration (the 12-digit RRN on UPI and IMPS, the UTR on NEFT and
    RTGS; spaces from PDF line wraps ignored), or the narration's first 48 letters and digits
    where there's none, plus date, direction and amount. The same in the PDF and the Excel
    export;
  - stable ids: `import-` + the first 32 hex digits of the key's SHA-256, with identical rows
    in one statement numbered in order, so a row keeps its id in every statement and format
    and an import skips rows the wallet already has under that id;
  - count-aware duplicate claiming across the whole statement. A row the wallet has under its
    own id claims that entry first, so of two identical lines only the one the wallet holds is
    flagged and the other is imported; then, strongest first: same bank reference, then same
    narration, then one narration containing the other (or a wallet entry with no payee). Rows
    whose references differ never match, so same-day payments of the same amount to different
    payees aren't swapped;
  - Vault's duplicate cleaner (`components/vault/DuplicateEntries.tsx`) groups imported rows by the
    same key and never removes rows with stable ids (they're all real); typed entries are left
    alone. Tests and a before/after replay over real statements: `scripts/check-duplicates.mjs`;
  - opening-balance anchoring to the earliest statement (`openingBalanceAsOf`); a statement's
    opening and closing are passed on only when it prints them (`openingKnown`,
    `closingKnown`), so a new account's 0.00 counts and an unknown figure doesn't;
  - one step from staged rows to the wallet (`mergeImport` in services/statementImport.ts,
    which `importTransactions` runs): rows the wallet has are skipped, stale adjustments come
    out in the same update, and the opening moves when this is the earliest statement;
  - forward/backward coverage-gap detection with optional single bridge adjustment, dated
    on the first missing day and named by the period it stands for, so importing any
    statement that covers part of that period removes it (`staleAdjustments`);
  - a tally card (`importTally`) that runs `mergeImport` itself and compares the wallet
    balance *as of statement end* with the statement's own closing balance, to the paisa.
    It also checks the statement on its own (`statementCheck`): opening + every row read =
    closing, no row left unticked that the wallet lacks, none ticked that it already has.
    `tallyTone` reads 'ok' when the wallet will match the bank, 'note' when the statement
    checks out but the wallet also holds other accounts, cash or typed entries (so its total
    can't equal one account's closing), and 'off' only when the import itself is short; the
    card then names the cause (rows that don't add up, rows left out, rows counted twice);
  - rows the reader couldn't place (no real day or no debit/credit side) are counted and
    named on the review; a row with no narration is imported as "Unknown" rather than
    dropped (`unreadableRows`, `importable`).
  - End to end: `scripts/check-import.mjs` runs the app's readers, `toTransactions`, the
    duplicate check, `importTally` and `mergeImport` on every statement in a folder (rows,
    debits and credits to the paisa, dates, ids, balance into an empty wallet, re-import),
    then per account in date order, reverse and random orders, and a gap bridged and filled;
    plus a wallet holding two accounts and cash (the check reads 'note', never 'off') and
    rows left out, ticked twice or missed by the reader (each reads 'off', by name).
  - Validated by simulation: 300 shuffled import orders of 15 real statements converge to an
    identical, to-the-rupee ledger.
- **Review UI** — paginated review with per-row edit, category auto-suggestion (Indian
  merchant/UPI regex patterns), duplicate flags, and a confirm()-guarded "Include Anyway".

---

## 5. Analytics (all on-device)

- **`analyticsService.ts`** — `prettyMerchant` (the payee after the payment rail, skipping UPI
  handles; a short code like "MF SIP" gives way to a fuller name; tidied by `utils/names.ts`
  `tidyName`, which title-cases but keeps acronyms and initials), `priceRises` (a payee charged
  a steady amount at least 4 times over 120+ days, CV ≤ 0.15, whose latest charge is up 5% and
  ₹10 or more), recurring-charge detection, income-stability tiers, daily-spend stats.
  `utils/names.ts` `paymentRail` names the rail (UPI, NEFT, Card, ATM…) for list rows.
- **Left to spend** (`services/leftToSpend.ts`, `services/ledger/left.ts`, from 1.5.6) — what can
  still be spent before the next pay: one figure on Home (`components/home/LeftToSpendCard.tsx`),
  its own page (`components/home/LeftToSpend.tsx`), Vault › Budget and the printed Budget Report.
  Until 26 Dec 2026 Budget worked out "Left at month end" by itself (a month's income less its
  spending, fixed lines due and the whole goal), so the same wallet had two answers.
  The period runs from the last pay to the next when the pay stream is confirmed and paid within
  45 days, from the pay day given until then, or through the calendar month (a setting in Budget).
  Left = money in + what else came in − spent − what left without being spent − bills still to
  come − (savings goal − invested − investments among those bills), read from the ledger:
  Money in and Spent are Cash flow's lines 1 and 2; invested, repaid, lent, tax deducted and
  payments still to sort are taken off, each net of what came back; left out are moves between
  your own accounts and Cash, borrowing, opening balances, what an employer pays back, a card's
  bill (its purchases counted on their days) and paying a friend back for a share that counted.
  Over a period that's the change in cash and bank, less what was borrowed and what's newly owed
  on cards and to friends: the check holds it to that on 300 random wallets. Bills are recurring
  charges expected from today to the end of the period (up to 7 days late still counts; weekly
  and fortnightly ones repeat; cash taken out isn't one) and what the budget's fixed lines still
  need beyond them. When this month's pay day has passed with no pay (a pay up to 5 days early
  counts), it covers today only. A month that's over shows what was left of it. The lines say what
  they hold (`movedWords`, `otherInWords`, `leftInWords`), with a way to sort what isn't.
  Checked by `scripts/check-left-to-spend.mjs` (the sum) and `scripts/check-one-figure.mjs` (the
  four places, drawn from one wallet).
- **Pulse** (`services/pulseAnalysis.ts`, from 1.5.6) — one pure analysis of a month that every
  Pulse page, the hub's wallet and the statement report draw from: six months of money in and
  out; spending added up day by day; bills (fixed-cost categories, and payees that charge on a
  schedule outside everyday categories), everyday spending and one-offs (at least 3× the month's
  median payment and ₹2,000); each category against its usual; payees; weekdays; and insights
  ordered worth a look, going well, good to know. Accuracy rules: the projection runs only
  everyday spending forward at its daily rate and adds bills still due from their schedule (rent
  and one-offs already paid are counted once); the live month is compared with the same day of
  the month before; "usual" and averages use only months the data fully covers (a first month
  starting after the 7th, or a last one ending more than 7 days early, is left out); when the
  newest entry is more than 3 days old the live month is read up to it and says so; shares are
  whole percents that add up to 100 (largest remainder). Checked by `scripts/check-pulse.mjs`:
  a hand-worked example plus invariants on 300 random wallets (about 20,000 checks).
  From 1.8.0, `familyMoney` adds money moved to Family payees (it's out of `counted`, so it
  reads every entry with the flow classifier): the month, the month before, what came from
  family and who it went to, to the paisa. Pulse shows it as "Sent to family" (tapping opens
  Money moved on the Family payees, ScreenSection `family`), and Flow's story and money
  diagram show it as its own outflow ("To family"), so Saved there is what was kept less it.
- **Statement report** (`services/statementReport.ts`, from 1.5.6) — Data Studio's HTML
  statement and CSV, built from Pulse's analysis month by month, so the figures match. The page
  uses the app's look (the stitched wallet, Manrope headings, Inter figures, caps labels), escapes every
  payee and note, and prints to PDF; the CSV has ISO dates, rupees to the paisa, how each entry
  counts (spending, income or money moved) and writes formula-like text as text. Checked by
  `scripts/check-report.mjs`. The old health check (`insightsService.ts`) is gone. From 1.8.0
  the CSV gains a last Account column when the wallet has accounts.
- **Full backup and restore** (`services/backup.ts`, from 1.5.8) — Data Studio's backup is
  version 2: every entry plus the opening balance and its day, budgets, the savings goal, the
  daily limit and the Money moved rules (version 1, up to 1.5.7, held entries and the opening
  balance). **Restore from a backup** reads either version and only adds: entries the wallet
  has (same id) are skipped and nothing is deleted. Every row is rebuilt field by field from
  the file, so only an entry's own fields come back; ids must be usable as Firestore document
  ids, and malformed rows or repeated ids are counted and left out. A sheet
  (`components/data/RestoreBackupSheet.tsx`) says what will happen before anything is written:
  entries to add, entries already there, rows left out, and the settings, which are restored
  only when ticked (ticked by default for an empty wallet). Entries go in through
  `importTransactions`, settings through `restoreSettings` (budgets, goal and limit in the
  file replace those here; Money moved rules are added unless one with the same match is
  here). Checked by `scripts/check-restore.mjs`.
- **To review** (`services/review.ts`, from 1.5.8) — a statement transfer out the importer
  couldn't name (stored as Transfer Out) and no payee rule covers shows as "To review" on every
  screen, because WalletContext's `transactions` are each entry under the category it reads as
  (`withShownCategories`); `storedTransactions` are the entries as saved, and backups use them.
  A rule that counts may carry a category (`PayeeRule.category`: a landlord's payments as Rent),
  which its payments show under. Nothing stored changes: an Edit saved without changing the
  category keeps the stored one (`categoryToStore`). After each import, and in Money moved, the
  review (`components/vault/ReviewPayees.tsx`) lists the payees still to review with a guess from the
  name (investment, rent or maintenance, software, family); a tap saves the rule. While
  payments to review are a quarter or more of a month's spending, Pulse doesn't compare that
  month with the one before (`PulseResult.review`). Checked by `check-spend` and `check-pulse`.
- **Reversals** (`services/reversals.ts`, from 1.5.8) — a credit that says it reverses or refunds
  a payment and names the same bank reference ("UPI/REV/…", "REV/UPI/…", HDFC's "REV-UPI-…")
  for the same amount, on or after the payment's day, cancels it: both are money moved
  ("Reversed"), so neither counts as spending or income. Each payment pairs once.
- **Redemption proceeds** (from 1.5.8) — fund redemptions are filed as Redemption proceeds, not
  Investment Returns, and are money moved (your own money coming back).
- **Payee names** (from 1.5.8) — a bank's four-letter code before the payee (IDFC IMPS), a UPI
  ID, or a payment gateway's code (PayU, BillDesk) is no longer read as the payee; HDFC's UPI
  Lite top-ups read "UPI Lite top-up"; a narration with nothing but numbers shows its rail
  ("UPI payment"). Vault shows the bank's whole narration once, under "From the bank".
- **Import receipts** (`services/importReceipt.ts`, from 1.5.8) — every import leaves a receipt:
  the statement's period, rows read, added, skipped as already in the wallet, left out on the
  review, unreadable, adjustments replaced, and how the balance check read (with the bank's
  closing balance and the difference). The last 20 are kept in the account's settings
  (`importReceipts`) and on the device; Import lists the last three. No payees, narrations or
  file names.
- **First use** (from 1.5.8) — a wallet with no entries and no opening balance opens on "Start
  your wallet" (import, add an entry, or restore a backup); Vault tells an empty wallet from a
  search that matches nothing; Pulse runs no projection for a month with no spending. Home's
  figure reads "Balance from your entries" (or "Balance on <day>" for an earlier month), the
  status reads "Saved to your account" with "Data through <newest entry's day>", and the
  Month / All time switch sits with the pockets it sets.
- **Contrast** (from 1.5.8) — secondary text is #72716E (Sage), #6B7179 (Slate) and #796E66
  (Terra) in the light themes, at least 4.6:1 on every surface; no text is drawn fainter than
  that. Checked by `scripts/check-contrast.mjs`.
- **Moved-vs-spent separation** — Transfer Out / Adjustment / Investment count in cash-flow
  totals but are excluded from every *spending* analysis (reports, Categories, heatmaps).
- **Inflow and outflow** (1.13.0, `services/cashflow.ts`) — Home's cards say Inflow and
  Outflow, not Income and Spending: every rupee in and out, whatever it was (a loan paid
  out is inflow, an EMI or an investment outflow). One account's card counts every entry of
  its own. All accounts leaves out, both ways, what only moved inside the wallet:
  `insidePairs` pairs a payment with its reversal (`services/reversals.ts`
  `reversalPartners`, both ways), cash moves with their Cash side, and transfers between
  your accounts (`ownPairs`), each side once and in that order; `cashFlow` leaves a pair out
  only when both sides fall in the period, so the balance at the start + inflow − outflow is
  the balance at the end (a transfer on its way at a month's end counts in each month). What
  was left out shows under the pockets ("Left out: ₹12K between your accounts, ₹500
  reversed", opening Money moved). Flow's 12-month balance (`BalanceTrend`) counts the same.
  Income and Spending stay where they mean exactly that: Pulse, Flow's story, budgets, Left
  to spend, Rewind and the report. Vault's filters, the edit sheet and New entry say Inflow
  and Outflow; Vault's and the report's CSVs write Inflow or Outflow as the type, which the
  statement reader also reads back (`readDirection`). `scripts/check-cashflow.mjs`: the sum
  holds to the paisa every month on 300 random wallets with transfers, cash and reversals,
  and the accounts' inflow less All accounts' is exactly what was left out.
- **Loans and cards** (1.13.0) — a payee type, `loan` (Money moved's "Loan or card"; the
  review offers it and guesses it from lenders' and card issuers' names): money from it is
  borrowing and money to it a repayment, both money moved (`MovedKind` `loan`, "Loans and
  cards"); money in filed as Loan & EMI is borrowing too. EMIs with no rule still count as
  spending. Left to spend leaves borrowing out of what came in, counts repayments as moved
  and still sets the next EMI aside as a bill. Versions before 1.13.0 drop a rule
  of a kind they don't know and save the list without it, so a Loan rule is saved as
  "ignore" marked `as: 'loan'` (`toStoredRule` / `fromStoredRule` in `types.ts`), on the
  device, in the cloud and in backups: they keep it and leave its payments out of spending.
- **Money moved, checking payments** (1.13.0, `services/reconcile.ts`) — Money moved works
  like a bank reconciliation: progress in rupees (`checkProgress`: transfers sorted by a rule
  or found in a pair are checked; to review is what has a card, money out to a named payee
  and money in from one from ₹5,000); the review oldest first, grouped by the age of each
  payee's oldest payment waiting (`agedReview`: This month, 1–2 months, Older, each with the
  money at stake; `ReviewPayees aged`); Between your accounts (`ownAccountsCheck`: payments
  sorted as your own account whose other side isn't in Wall·ette, by payee, with Import);
  and Matched (`matchedPairs`: transfers between your accounts and reversals, both sides and
  the bank reference). `scripts/check-reconcile.mjs`.
- **The ledger** (1.15.0, `services/ledger/`; the owner's booking framework, docs: "Plan 1.15
  ledger and reports") — every entry is booked as balanced postings (`bookWallet` in
  `wallet.ts` → `WalletBook`: accounts, postings, events, entries and the chart; `engine.ts`
  checks Dr = Cr and the invariants) from the framework's templates (`templates.ts`: Inflow,
  Outflow, Transfer, Adjustments) and accounts (Asset, Liability, Clearing). Categories are
  its fields (`fields.ts`; 1.14's names read as fields through `legacy.ts`, and people's own
  fields sit under a group, `ownFields.ts`). Unsorted money waits in Clearing (Unsorted
  Inflow/Outflow, neither income nor spending) and the reports say Provisional; a refund
  reduces its category; a card's spending books at the swipe and its bill is a transfer; an
  EMI waits in Clearing: Loan Payments for the lender's split (after 45 days the schedule's,
  Estimated); income is booked gross, its TDS a tax credit. What the person decides is one
  document per wallet, `settings/ledger` (`ledgerSettings.ts`): clearings (Review's answers
  and matches), cash counts, values (Update values), the budget plan, the months' close log,
  loans' and deposits' terms, a lender's years, a CAS's holdings and the TDS typed or read for
  a year; a backup carries it, and a hand-over moves it with the wallet. Checked by
  `check-ledger` (the framework's 36 Booking Examples first) and `check-ledger-wallet`
  (balances to the paisa and the net worth bridge on 300 random wallets).
- **Vault's reports** (1.15.0, `services/ledger/reports.ts`, `budget.ts`, `statements.ts`;
  `components/vault/`) — one month for Entries, Cash flow, Budget, Net worth and Review.
  `cashFlow`: money in and spending by line, where the surplus went, and whether the closing
  ties to the bank statements (`statementTies`). `netWorth` and `worthBridge`: opening +
  surplus + realised and unrealised gains + opening adjustments = closing, each line with how
  it's known (statement, estimate, at cost) and its day; `assetMix`. The headline's change
  is what the month did (`worthChange`: surplus and gains); balances added for what was there
  already are named beside it, not counted. `budgetReport`: the
  plan's groups (fixed ones Paid or Due), category limits, alerts at 90% and over the pace,
  suggestions (`planFromBudgets` reads 1.14's budgets); what's left is Left to spend's figure. `monthState`: Closed when every
  account's statements reach the month's end (Reopen is logged), Reopened, Revised. Printed
  Cash Flow, Budget and Net Worth statements (`components/vault/printStatement.ts`: a print
  tab on the web, a file to share on phones). `check-report`, `check-cashflow`.
- **Documents** (1.15.0, `services/documents/`) — read on the device at Import, only their
  numbers kept: card statements (HDFC Bank, ICICI Bank, SBI Card, Axis Bank; the card is an
  account and its bill pairs with the bank's payment), lenders' statements and interest
  certificates (HDFC Bank, SBI, ICICI Bank, LIC HFL, others read the same way; each row splits
  the EMI it matches), CAS (CAMS and KFintech; NSDL; CDSL; each kind of holding valued as a
  whole on its day, its units kept) and the AIS (the year's TDS by kind). Built
  from public layouts and checked on made-up copies (`check-documents`).
- **What investments are worth** — funds, shares, ETFs, bonds and gold bonds keep the CAS's
  value and day (from 1.15.2, the owner's decisions of 25 Dec 2026). Net worth calls that value
  out of date after 35 days, when the next month's CAS is due. A kind's first CAS books what the
  entries didn't hold as a balance added, not that month's gain; the next one's difference is an
  unrealised gain or loss. Exchange rates are the only prices fetched from outside: 1.15.0 and
  1.15.1 fetched funds' NAVs (AMFI's file on phones, `mf.captnemo.in` by ISIN) and shares'
  closing prices (BSE's daily file, on phones) on each device, valued the months before a CAS at
  past NAVs, and kept them there; 1.15.2 removes what they kept (`services/thisComputer.ts`).
  That code is in git, last at `bb46c86` (funds) and `b3892a0` (shares). What's bought after a
  CAS counts at cost, and the line keeps the CAS's day. `check-prices`.
- **Nothing kept is a list right inside a list**: Firestore refuses it, and with it the whole
  document. 1.15.0 and 1.15.1 kept a fund's units after each transaction so, for those past NAVs:
  a CAMS or KFintech CAS showed "1 change didn't save", and was gone at the next start, with any
  change made to the books' settings after it. 1.15.2 doesn't keep them. `check-documents` asks
  Firestore's own library about what each document adds.
- **Family and Shared in Vault** (1.15.0, `components/vault/vaultScope.ts`, `household.ts`,
  `services/ledger/snapshots.ts`) — Personal | Family | Shared (only those there are) at the
  top of Cash flow, Budget and Net worth (in Vault's top bar in 1.15.0; from 1.15.1 Vault's top
  is the same for everyone). They then show the household's or a sharer's statements, read
  only; Entries and Review are always each person's own, with no switch. For a share
  of every account the owner's device writes each month's `s_YYYY-MM` (`monthStatements`: net
  worth; from Summary up, cash flow and budget) and, at Every entry, each financial year's
  `tx_YYYY` (`ledgerTaxPack`). Each family member's month carries `st` (`memberStatements`:
  cash flow, spending by budget line, Family Support to and from the household, and net
  worth only when the member's `worth` switch is on); `householdMonth` adds them up with
  moves between members taken out. The rules check both shapes.
- **Tax pack and Books from the ledger** (1.15.0, `services/ledger/taxYear.ts`,
  `yearBooks.ts`) — `ledgerTaxPack`: income gross, TDS by kind with its source (the AIS, typed
  for the year in Update values › TDS for a year, or on the entry), home loan interest and
  principal apart, gains on what was sold, deductions by field. A business's or an HUF's
  money to or from its owner's own account is Capital Introduced or Drawings, and Books'
  figures (`ledgerYearBooks`) and an HUF's tax pack read from the ledger.
- **Feature screens** — Pulse (a hub and pages: Trends, Categories, Recurring with price rises,
  Insights, with "Ask Wall-ette" marked coming soon), Category Split (interactive SVG donut with merchant drill-down), Income
  Insights (Flow), Left to spend, Rewind (lifetime timeline) with exportable "Wall·ette
  Wrapped" canvas cards. Fee Hunter was removed in 1.5.6.
- **A wallet on its way** (1.5.9) — signing in on a device for the first time, or after
  signing out (which clears this device's copy, `services/session.ts`), the entries come from
  the cloud: a few seconds for thousands of them. `walletLoaded` (WalletContext) is false until
  the first snapshot with entries in it, or the server's answer; until then Home and Vault show
  "Getting your wallet" (`components/app/WalletArriving.tsx`), never "Start your wallet" or an
  empty Vault. After signing in, `WalletProvider` mounts under the welcome splash and stays
  mounted into the app, so the entries start arriving two seconds sooner. User Timing marks
  (`utils/timing.ts`: `signin:done`, `wallet:listen`, `wallet:arrived`, `wallet:shown`) time
  it in a performance trace.
- **Entries stored by month** (1.6.0, `services/months.ts`, `services/monthStore.ts`) — one
  Firestore document per month, `users/{uid}/months/{YYYY-MM}`, holding `entries`, a map from
  entry id to the entry; a month past 900 KB spills into `YYYY-MM-2`. Each entry is saved or
  taken out by its own field (`setDoc` with `mergeFields`), so it's replaced whole and two
  devices changing one month keep both changes; a new day in another month moves it in one
  batch. `readMonths` reads an id found in two documents once. Where a wallet's entries are is
  `storageRef` in WalletContext: `months`, or `legacy` (one document per entry) until its
  one-time move has run. The move runs at the first start online of 1.6.0 (or the web app):
  this device's queued changes reach the cloud, settings say `entriesIn: 'moving'` (from then
  the rules refuse older versions' changes to the old documents), the old documents are read
  through Firestore's REST API (the SDK would store each in the offline cache first), the
  months are written, settings say `'months'`, and the old documents are deleted through the
  REST API (`oldEntriesLeft` until done; an old document the months lack is saved first).
  Changes made during the move wait for it. A move that fails clears `entriesIn` so older
  versions can write again, and runs at the next start. Settings that say `'months'` while a
  device listens to the old documents restart its listeners. Checked by `check-months` (with
  the Firestore emulator: the rules, whole-entry saves, two devices, the move to the paisa) and
  in Chrome against the emulators: a 2,700-entry wallet moved and shown in about 2 s, then on a
  new device in 0.3 s (3.1 s before), or 0.9 s (10.7 s before) at a quarter of the CPU.
- **Bank accounts** (1.6.0, `components/home/BankAccounts.tsx`, Self → Your data) — each account
  Wall-ette has read a statement from (`accounts` in settings, from 1.5.9) with its balance:
  its opening balance plus its entries (`services/accounts.ts` `accountSummaries`). Rows
  imported before 1.5.9 count in the account that took over the opening balance from then,
  from that balance's day; entries typed in, and rows from statements that don't show their
  number, are "Other entries". Together they make the balance on Home. Tapping one opens
  Vault filtered to it (`utils/vaultAccount.ts`); Vault's filters offer every account once
  entries are in more than one place. Checked by `check-accounts`.
- **Accounts and Cash** (1.8.0, the same screen, now "Accounts") — accounts are added by hand
  too (`components/home/AccountSheets.tsx`: bank, last four digits, a name, what it holds today;
  the first seven banks named as their statement readers name them, so a later statement
  joins the account), named, archived (kept, out of pickers and Home) or removed while empty.
  Cash is an account (`cash` in `accounts`, `added`, `counted`): from the day it's counted,
  withdrawals and cash deposits are money moved, and from the next day each has a Cash side
  (`cashMoves`: the same amount the other way in Cash, worked out from the bank's row, never
  saved, id `cash-<id>`, `cashOf`), so banks and Cash add up to the balance and what's spent
  in cash counts from Cash. Count your cash turns a difference into one entry ("Cash spent,
  not logged", or an Adjustment) and records the day; the bell reminds after a month of use
  without a count. Every entry can carry an account: New entry and Edit offer the accounts
  (last used, else Cash), an import without an account number asks which account, a
  payment alert's last digits pick the one account they name (`accountByDigits`). Home shows
  each place's balance under the total once there's more than one; the CSV export gains an
  Account column. Transfers between your own accounts pair (`services/ownTransfers.ts`: same
  amount, two of your bank accounts, the credit a day before to two days after; sure when a
  narration names the other account's last four digits, both say SELF or both name you;
  likely when both are Transfer Out/In of ₹1,000 or more within a day and nothing else could
  be the match), and both halves are money moved ("My accounts") unless a payee rule or a
  reversal says else; "Not a transfer between my accounts" in Vault records the entry in
  `notPaired`. The name you give Wall-ette is `profileName` in settings. Free holds one bank
  account and Essential two (and two cards, two wallets); Cash is on every plan. On a plan
  without card statements (Free), with none in the wallet, a card bill paid from the bank is
  card spending, not itemised (`X-CARD`, `cardBills` in `services/ledger/wallet.ts`), instead
  of waiting in Card Bills for a statement that can't come. Checked by `check-accounts`, `check-own-transfers`,
  `check-spend` and `check-notifications`.
- **Set-up** (1.8.0, `components/app/Onboarding.tsx`, `components/app/SetupHost.tsx`,
  `services/onboarding.ts`) — a new member's empty wallet gets eight short steps after the
  account is created: Welcome (what stays private), You (a name, `profileName`, and the
  currency shown), Your money (bank accounts and Cash, the sheets from Accounts), Bring it in
  (a statement, payments from apps on Android, or by hand: where set-up ends), Your month (a
  savings goal, up to three budgets, the pay day: `payDay` in settings, which Left to spend
  uses from pay day to pay day until it sees a confirmed pay), Keep it safe (fingerprint
  unlock and the lock delay on Android, two-factor sign-in), Family and friends (Hub, and
  from 1.9.0 "I'll start a family", which ends on the family page) and Done. Every step has Skip and Back (Android's back button too);
  a step's choices are saved when it's left forwards; the step reached is kept on the device
  so a restart resumes there. `SetupHost` decides once, only when the settings have come from
  the server (or the device is offline) and the wallet has arrived: an empty wallet with no
  record gets the steps; a wallet with entries, accounts, budgets, a goal or rules and no
  record is a member from before 1.8.0, recorded as `existing`. The record is `onboarding:
  { version, done, at, existing?, listDismissed? }` in settings, so it shows once per account
  on any device. Home then shows Getting started (`components/home/GettingStarted.tsx`: accounts,
  entries, the month, the lock where the phone can, two-factor, Hub, the family), or New in Wall·ette for
  existing members (name your accounts, Cash, two-factor, from 1.9.0 the family); each item is done when the wallet
  shows it, and the card goes when all are done or on Hide. Your name is also in Self →
  Account and security. Checked by `check-onboarding` and `check-left-to-spend`, and against
  the emulators (a new account gets the steps; a member from before, also on a new device,
  never does).
- **Account cards** (1.9.0, `components/home/AccountCards.tsx`) — with more than one account,
  Home's wallet is a stack: all accounts on top, each account and Cash behind it (their
  edges show at the right, smaller), each in its own deep shade (from the account's key,
  so it follows the account, never its place; Cash khaki; the first card the theme's).
  Swipe the top card away (pointer events, `touch-action: pan-y`, a flick or a fifth of
  its width) for the next, back for the one before, or tap a dot; arrow keys too. Each card
  is the account's balance at the period's end and (from 1.13.0) its inflow and outflow,
  every entry as its statement shows it, so its balance moves by exactly inflow − outflow
  (`services/accounts.ts` `accountPeriod`, to the paisa; with what no account claims they
  make the wallet's own, `check-accounts`); income and spending until then. Entries opens
  Vault on it, and the period switch is shared. The strip of account chips is gone. One account keeps the one card.
- **Family** (1.9.0, Home's third mode: Personal · Family · Hub; `components/family/`,
  `context/FamilyContext.tsx`, `services/familyStore.ts`, `services/familyShare.ts`,
  `components/app/FamilyShareHost.tsx`, docs/PLAN_1.9.0.md) — one family per account, up to 10
  accounts, started by its owner, joined with a link (`/app/family/<CODE>`, 14 days, reused
  while a week is left). Each member chooses what the family sees (Nothing, monthly totals,
  every entry) and from which month (this one, 3 or 12 back). `FamilyShareHost` writes the
  open wallet's months from the device, to the paisa of its Pulse (`monthShare`: spent, in,
  sent to family, moved within the household when the payee is another member's name,
  spending by category capped at 60, entries newest first capped at 3,000), only when a
  month changed (`shareSignature`), after the wallet has arrived; sharing less is taken out
  at once (`trimShared`). The family page shows the household's month (spent, in, kept, sent
  to family, moved between members counted once), the members, categories and entries, and
  offers to mark members' names as Family payees. Listeners wait until the server has the
  family (`listenFamily`'s `saved`). Checked by `check-family`, `check-family-server`,
  `check-family-rules`, `check-family-share` and the emulator runs.
- **Shared** (from 1.13.0, Home's third mode: Personal · Family · Shared; `components/shared/`,
  `context/SharedContext.tsx`, `services/shareTypes.ts`, `services/shareStore.ts`,
  `services/sharedCopy.ts`, `services/shareInvites.ts`, `components/app/SharedHost.tsx`,
  `functions/src/shared.ts`; docs: Plan Shared, profiles and money terms §3) — letting someone
  (a CA, an adviser, family) see part of your money, read-only. Up to 3 shares an account
  (waiting or opened). The owner chooses who it's for, how much they see (Balances, Summary,
  Every entry, with notes or not), which accounts (all, or up to 20), which months (the last
  12, rolling; from a month, at most 36 back; or a financial year, April to March) and until
  when (a day in India, within two years, or until stopped). The server makes, changes, opens
  and ends each share (`shareCreate`, `shareChange`, `shareRelink`, `shareInvitePeek`,
  `shareAccept`, `shareStop`, daily `tidyShares` at 05:30 IST: shares past their end end, a
  rolling share lets its oldest month go, spent links go; `forgetShares` on account deletion).
  `shares/{id}` holds account names, never keys (no digit runs); the keys go to
  `users/{uid}/shareKeys/accounts`, which only the owner reads and only the server writes;
  `users/{uid}/shareLog` is the owner's record of each share, change, opening and ending
  (Account and security → Sharing history), server-written, never edited. A link is
  `/app/shared/<CODE>` (Hub's codes, 14 days, reused while a week is left), for one person
  with a Wall·ette account; once opened it only takes that person back to the share, and
  anyone else is told it's taken. `SharedHost` writes the copy from the owner's device, for
  the shares of the wallet that's open, after the wallet has arrived and, for a share of some
  accounts, once it knows which (it writes nothing until then): `balances` (each account's
  balance by name, the total, investing and borrowing over the months), `m_YYYY-MM` (Home's
  inflow and outflow for the accounts shared, moves between two of them left out; the same by
  kind, adding up to them; Pulse's income and spending; spending by category, 60 at most) and
  `e_YYYY-MM_N` (the month's entries from the ledger: a payment split in Split as your share
  and the part lent; payees as Vault shows them less any run of four or more digits; parts of
  at most 2,000 entries and 800 kB), in paise, only what changed (`copyPlan`: entries, then
  their month, then the balances), deleting what the share no longer covers. The rules
  (`SHARED`) let the owner write only at the share's level and within its months, in shape,
  and let the person it's for read until its end; they ask about an entry in `questions/`,
  which the owner answers (Shared, Vault's entry, the bell). The viewer (`SharedView`):
  Balances, Summary, Entries, with CSV downloads (`summaryCsv`, `entriesCsv`; formulas
  written as text), and at Every entry a Tax pack (`services/taxPack.ts`), worked out on the
  viewer's device from the entries it already reads, for one financial year at a time: lines
  a CA checks for a return, grouped as income (salary, interest, dividends, rent, fees),
  investments (bought, sold or redeemed), possible deductions (only under the old regime:
  life insurance, PPF, ELSS and tuition; the NPS of your own; health insurance; home loan
  EMIs; rent; donations; other insurance to check) and tax paid and refunds, each found from
  the entry's category, kind and payee (`taxLinesOf`, one deduction line at most an entry),
  with its section: the Income-tax Act, 1961's up to FY 2025–26 and the Income-tax Act,
  2025's from tax year 2026–27, with the old number in brackets (`sectionText`); what part
  of the year is shared (`coverText`; a year still running reads "so far"); and a CSV of
  every line's entries and total (`taxPackCsv`). It suggests, it doesn't decide: the app says
  so, and the terms. A business's or an HUF's wallet (from 1.13.0) says so on its balances
  (`wallet`: its type and, for a business, `does`, `form` and `gst`, never the GSTIN; the
  rules' `shareWallet`), entries in Cash carry `k: 'cash'`, and each half of a move inside
  the wallet whose other half is shared names it (`o`), so at Every entry the viewer has
  Books too, worked out like the owner's (`sharedBookEntries`, `BooksBody`; to the paisa on
  300 random wallets in `check-shared-copy`). Checked by `check-shared`, `check-shared-copy`,
  `check-shared-rules`, `check-shared-server`, `check-tax-pack` and `check-app-links`.
- **Profiles you manage** (1.9.0, `context/ProfilesContext.tsx`, `services/profileStore.ts`,
  `components/account/ProfilesSheet.tsx`) — up to 5 wallets inside the account for family who don't
  sign in (`users/{uid}/profiles/{pid}`: `name`, and `settings/preferences` and `months/` as a
  wallet). `WalletProvider` takes the profile and is mounted again on a switch (Home's chip;
  kept on the device as `activeProfile_<uid>`); the month store takes the wallet's path; the
  device's copy is keyed `key~pid_uid`. Payments from apps wait, and Hub shares are off,
  while a profile is open. A profile joins the family as its own member (`{uid}~{pid}`,
  `role: profile`, `managedBy`), shared from the device while its wallet is open. Deleting
  one deletes its wallet (out of the family first); deleting the account, from your own
  wallet, deletes them all. Checked by `check-profile-rules` and the emulator runs.
  From 1.13.0 (docs: "Plan Shared, profiles and money terms" §4) each has a type
  (`services/profileTypes.ts`; none is family): a family member's (`relation`, a monthly
  `allowance` in paise, shown as what's left on its Home), a business's (`does`, `form`,
  `gstin` checked with GSTN's check digit, `invoices`, which follows what it does until
  chosen) or an HUF's (`karta`); the rules (`profileShape`) take each type's details only.
  Whose wallet picks the type first (`ProfileEditor`), shows each one's line and opens its
  details, where the type can change; only family members' join the household. A business's
  or an HUF's wallet has Books on Home in place of Left to spend (`components/vault/Books.tsx`,
  `services/books.ts`): by financial year, on a cash basis, a business's profit and loss
  (receipts by category, other income, expenses less refunds; GST, TDS and income tax paid
  kept out as taxes), cash flow (from the work, investments, capital introduced, drawings,
  loans, other money moved, adding up to the change in its accounts; a move inside the wallet
  left out only with both halves in the year), presumptive income (`services/presumptive.ts`)
  and a CSV; an HUF's income and outgoings, cash flow and its tax pack (`TaxPackView`).
  Presumptive income takes the year's receipts and those into Cash: for each scheme that may
  fit (a practice: section 44ADA; freelance work: 44ADA or 44AD; any other business: 44AD;
  an LLP: none; section 58, Sl. No. 3 and 1, from tax year 2026–27), the least income
  declared (50% of receipts; 6% of those by bank and 8% of the rest) and its limit (₹50 lakh
  or ₹2 crore, or ₹75 lakh and ₹3 crore with no more than 5% in cash, from FY 2023–24).
  Pulse speaks a business's words (`PULSE_WORDS`: receipts, expenses, profit). A business's categories are on the one list, first
  in its wallet (`categoryList`, `categoryOptions`; New entry's chips, the review's and Money
  moved's answers say "The owner"); Capital introduced and Drawings are money moved
  (`moved: 'owner'`), and "my account" money in a business is the owner's unless it's a move
  inside it (`sharedCopy.ts natureIn`, nature `owner` in Shared too). A business that bills
  clients keeps invoices (`users/{uid}/profiles/{pid}/invoices/{id}`, `services/invoices.ts`,
  `invoiceStore.ts`, `components/data/Invoices.tsx`; the rules' `invoiceShape`): owed and late,
  paid by an entry suggested by amount and client or by hand, cancelled, as CSV. A family
  member's profile can be handed over to their own account (`services/handover.ts`,
  `components/account/HandoverSheets.tsx`, `functions/src/handover.ts`): a link
  `/app/handover/<CODE>` (14 days, one person; `handovers/{code}`, server-written, read by
  the account that made it) taken by an account whose own wallet is empty moves the wallet's
  months and settings to it (`takenPreferences`: the wallet's own settings, the account's
  name, set-up and two-step sign-in kept), gives it the profile's place in the family with its
  months, ends shares of it, and deletes the profile; a second try carries on from its step.
  Set-up waits while a hand-over link is open. **Under-18s (3 Dec 2026 review; off until
  `config/app.childAccounts` is true, once the terms that allow them are live):** the panel
  asks whether the person is under 18; for a child, the person sending the link ticks that
  they are 18 or over and the child's parent or lawful guardian and agree, and the link
  records it (`child`, `consentAt`; sending it again confirms it again; an adult's link for
  the same profile replaces a child's and the other way round). The person taking an adult's
  link ticks "I'm 18 or over" (`over18`, recorded as `ageConfirmed: 'adult'`); a child's link
  needs no tick and records `ageConfirmed: 'child'`. A taken child's link stays when the
  parent's account is deleted, as the record of the consent, and goes with the child's
  account (`keptAfterMakerLeaves`). A child's account (1.15.2): the server refuses it a
  share, and a family its parent isn't in, asked in or asking others in
  (`childWithoutGuardian`, from the link it took, which the app can't change); taking the
  wallet ends any share made before. The app reads `ageConfirmed` (`services/notices.ts`
  `child`) and offers it no plan to buy, no share and no family to start; a gift code still
  works. The terms and privacy policy allow it (approved by a
  lawyer on 3 Dec 2026; the draft and the lawyer's questions: the project doc "Under-18 users:
  terms and privacy draft"). Checked by `check-profile-types`, `check-books`,
  `check-presumptive`, `check-invoices`, `check-handover`, `check-profile-rules`,
  `check-handover-server` and `check-pulse`.
- **Payments from your apps** (1.6.0, Android, off until turned on in Self → Your data →
  Payments from your apps, after a disclosure) — `PaymentAlertListener` (a
  `NotificationListenerService`) keeps notifications from the apps in `PACKAGES` (Google Pay,
  PhonePe, Paytm, BHIM, the banks' apps; the same list as `services/paymentAlerts.ts`
  `PAYMENT_APPS` and the manifest's `<queries>`) that show an amount, never OTPs, in
  `PaymentAlertStore` (app-private SharedPreferences, at most 300) until the app reads them;
  every other notification is dropped unread, and the manifest asks Android 12+ for alerting
  and silent notifications only. `PaymentAlertsPlugin` ("PaymentAlerts") gives the app their
  status, the access screen, the notices and shared text; `services/paymentAlertsBridge.ts`
  wraps it (nothing on the web). `components/data/PaymentIntake.tsx` runs while the app is open and
  unlocked, on start and on each kept notice: `services/paymentAlerts.ts` reads each one
  (payment-app phrases, or the bank-alert reader from `feature/sms-capture`) and
  `services/captured.ts` `planIntake` adds sure ones (Undo for 8 s), keeps the rest for "Add
  this?" (`services/paymentInbox.ts`, `wallette_toCheck_<uid>`, on the phone only) and skips
  what's in the wallet already: the same notification, a repost within 10 minutes, another
  app's notice of the same payment within 15 minutes. Entries carry `via` (the app) and a
  statement-style narration (rail/reference/payee). On import, `capturedRows` pairs statement
  rows with them (reference, else amount, a day either side and the payee's words) and the
  rows take their place with their category and note (`carryOver`), out of the wallet in the
  same step (`removeIds`, `importTally`'s `replaces`). Share to Wall-ette: an `ACTION_SEND`
  text/plain filter on `MainActivity`; from 1.10.0 a payment it reads with certainty and like
  nothing in the wallet (by reference, else amount and direction within a day) is added with
  Undo (`planShared`), anything else waits for a tap. Sign-out turns the reader off. On the web
  (from 1.11.0) Your data lists it too, and its screen says why it works only in the Android
  app (a browser can't read the phone's notifications), with Import a statement and Add an
  entry. Checked by `check-payment-alerts` and `check-captured`.
- **Payments from your apps while the app is closed** (1.10.0, Android) — when the listener
  keeps a notice and `MainActivity` isn't in front, `CaptureJob` (JobScheduler, two seconds
  later so an app's repeat of the same payment is read with it; expedited from Android 12, as a
  regular job can sit in Android's batches for many minutes; with a connection, retried with
  backoff) runs `CaptureRunner`: a hidden WebView loads
  `capture.html` (a second Vite entry, `background/capture.ts`) from `assets/public` on the
  app's own origin, `https://localhost`, so it shares the signed-in session (Firebase Auth's
  IndexedDB), the inbox and "Ask me first" (localStorage) with the app. The page runs the same
  `planIntake` against the month documents around the notices (Firestore with a memory cache,
  so it never competes with the app's own), writes with `commitChanges`, and answers within 45 s
  through the `WalletteCapture` bridge; unconfirmed writes count as failed and are retried, and
  entry ids come from the notification, so nothing is added twice. With paid plans on and no
  plan, notices wait for the app, as there. `CaptureNotices` then posts "Added" (one per run,
  Undo) on a silent channel and "Add this?" (each, Add / Not a payment) on a normal one, both
  private on a locked screen; `CaptureActionReceiver` runs the buttons through the same page.
  Opening the app clears them and reloads the inbox (`reloadInbox`). One page runs at a time; a job
  that comes while one runs waits for it and runs right after (a button tapped while payments
  are being added isn't lost or held back). Debug and test builds log each job's answer (`adb logcat -s WalletteCapture`) and post
  a given answer's notifications when the app leaves the front (`--es fakeCapture <base64 of
  the Result JSON>` on `am start`), so they can be tried without a signed-in wallet; the page
  itself is run by `scripts/check-captured.mjs`. 1.10.0 also reads CRED,
  Navi, MobiKwik, super.money, Bank of Baroda, PNB, Canara, BOI, IndusInd, YES, Federal and AU.
  Still never SMS or a messaging app: Play's SMS policy forbids deriving SMS data by other
  means (PLAN_1.6.0.md).
- **The iPhone app** (from 1.11, docs/IOS.md; released with Android and the web, docs/RELEASE.md) — the same web code in a Capacitor 8
  iOS project (`ios/`, Swift packages; regenerated from Capacitor 8.6's template with
  SceneDelegate), bundle ID `com.wallette.app`, iPhone only, published by SERNET Financial
  Services. `utils/platform.ts` has `PLATFORM`, `IS_ANDROID`, `IS_IOS`: Payments from your apps,
  Share to Wall-ette, Play updates and billing stay Android only, and the iPhone app names no
  other platform (Apple's guideline 2.3.10; `scripts/check-iphone-words.mjs`, 1.15.2);
  notification channels are Android's; crash reports wait for `GoogleService-Info.plist`;
  sign-in offers Apple and Google from 1.12.0 (`services/socialLogin.ts`; Google only beside
  Apple), with Sign in with Apple in `ios/App/App/App.entitlements` and Google's URL scheme in
  Info.plist; the lock follows `pause`/`resume` on iOS
  (Face ID and Control Center only make the app inactive). Built by
  `.github/workflows/ios-build.yml` on GitHub's `xcode-27` Mac (Xcode 27, iOS 27 SDK): an unsigned simulator
  build on every push to `main`, an upload to TestFlight when a push to `beta` raises versionCode, and on demand a signed archive (`scripts/ios-signing.py`
  sets manual signing on the app target only) uploaded to App Store Connect with the API key.
  `PrivacyInfo.xcprivacy` declares UserDefaults and file timestamps, no tracking.
- **Importing in five steps** (1.6.0, `components/data/ImportStatement.tsx`) — Format (PDF or
  Excel; picking one opens the file picker for it), Statement, Balance check, Categories,
  Summary, with a step bar. The balance check's status and the categories' status are shown
  apart, and both are labelled on the receipt. From 1.10.0 the screen is in parts:
  `components/data/ImportStatement.tsx` lays out the steps, `components/import/useImport.ts` holds
  the state and what each step does, and each step's screen has its own file in
  `components/import/` (`ChooseStatement`, `ReviewBalance`, `ReviewCategories`, `EditRow`,
  `ReviewFooter`, `ImportSummary`; shared pieces in `parts.tsx`; your own bank's set-up in
  `BankSetup.tsx`). From 1.13.0 the review's words (the balance check's message, the account
  line, both statuses) are pure functions in `reviewText.ts`, checked by `check-import.mjs`,
  and your own bank's set-up has a hook of its own (`useBankSetup.ts`: reading with a saved
  set-up, setting one up, saving it, Change set-up), lent the import's stages by `useImport`.
- **Vault's list** (1.5.9) — draws 100 entries, then 100 more per "Show 100 more"; a new
  search, filter or order starts again from 100. The count, the totals and the CSV export cover
  every match. A wallet of thousands drawn at once was slow to open and to scroll.
- **Flow's money diagram** (1.5.9) — each column is `flowColumn` in
  `services/analyticsService.ts`: streams of at least 4% (at most four), then "Other" for the
  rest. Payees are grouped by the name shown (`byLabel` with `prettyMerchant`), so one payee's
  NEFT and RTGS narrations are one stream, and the Other category joins the pool, so no name
  appears twice (`scripts/check-spend.mjs`).
- **Notifications** (from 1.5.6) — the bell on Home (`components/home/NotificationCenter.tsx`).
  `services/notifications.ts` builds them on the device from data the app already has:
  failed unlock attempts from the security log (`services/securityLog.ts` reads the latest 30;
  a wrong password followed within 5 minutes by an unlock is a typo and left out), categories
  at 80% and over their budget this month, today's spending over the daily limit, entries
  imported twice, price rises still being charged (last charged within 45 days), recurring
  charges due in the next 3 days, an import reminder when the
  newest entry is 30 days old, last month's savings against the goal (once the data reaches
  this month), a downloaded update and this version's release notes. Each notification's id
  names its subject (`budget:Dining:2026-11:over`, `due:<payee>:<day>`), so new ones stand out;
  seen and dismissed ids are kept on the device under `walletNotifications_<uid>`, which
  sign-out removes. Tapping one opens its screen: `utils/screenSection.ts` opens Flow on Goals,
  and price rises and bills due open Pulse's Recurring page. Nothing new is collected or sent, so the Data safety
  answers don't change. Checked by `scripts/check-notifications.mjs`.
- **Phone notifications** (from 1.5.6, Android, off until switched on in Self → Alerts and
  limits) — `services/phoneNotifications.ts` plans them, `services/phoneNotifier.ts` posts
  them, `components/app/PhoneNotifications.tsx` re-plans 2.5 s after the wallet changes. Bills: a
  reminder at 18:00 the evening before a recurring charge is due (09:00 that day once the
  evening has passed), for the next 7 days, at most 8; each re-plan replaces the waiting ones,
  so a paid or stopped bill loses its reminder. Alerts: the bell's budget and daily-limit notes,
  each shown once (ids remembered in `walletPhoneShown_<uid>` for 60 days); switching on counts
  the ones already there as shown. From 1.15.2 also the store's next charge (`planReminders`: the
  free month's first, and a yearly plan's renewal), at 10:00 and planned ahead, so it comes even
  if the app isn't opened again. That one doesn't wait for the switch: the phone is asked for
  permission when the plan starts (`startPlanReminder`), and on Android it has a channel of its
  own, "Your plan". Tapping one opens its screen (after the lock). Sign-out and
  account deletion cancel waiting reminders and clear shown ones. Checked by
  `scripts/check-phone-notifications.mjs`.
- **Haptics** (`utils/haptics.ts`, from 1.5.6) — a light tick on tab changes and switches, a
  success buzz on saving an entry, a warning buzz on removing; Android only, off with Self →
  Appearance → Vibration (`walletHaptics`, per device).

---

## 6. Native Android build

| Item | Value |
|---|---|
| Capacitor plugins | core 8.6.2 (its `SystemBars` styles the bars) · app 8.0.1 · filesystem 8.1.2 · share 8.0.1 · haptics 8.0.2 · local-notifications 8.3.1 · `@aparajita/capacitor-biometric-auth` 10.0 · `@capawesome/capacitor-app-update` 8.1.1 (Play in-app updates; on iPhone, only its App Store page) · `@capacitor-firebase/crashlytics` 8.6.0 (crash reports; Gradle: `firebase-crashlytics-gradle` 3.0.8, `google-services` 4.4.4) |
| Firebase (native) | Android app `com.wallette.app`, registered 20 Nov 2026 (`1:881370415293:android:b9d1da6f023d700e1877d4`). Its `android/app/google-services.json` is gitignored, and the build stops with the command to download it if it's missing |
| SDK levels | minSdk 24 · target/compileSdk 36 (Play's minimum from 31 Aug 2026) |
| Toolchain | Gradle 8.14.3 · AGP 8.13 · JDK 21 (Temurin); `patch-capacitor-gradle.ps1` pins plugin modules to Java 17 |
| Signing | Website APK: PKCS12 keystore at `private/my-release-key.keystore` via gitignored `android/key.properties` (exposed in audit C2; due to be retired). Google Play: a new upload key via gitignored `android/upload.properties`, used by `npm run android:bundle` (`-Pplay`); see `docs/PLAY_SUBMISSION.md` |
| Windowing | Edge to edge on every version: `MainActivity` calls `EdgeToEdge.enable` with transparent bars (Android 15+ is edge to edge anyway). Capacitor's `SystemBars` passes the bar insets to CSS on WebView 140+; `index.html` turns them into `--sat`/`--sab`, pads the body and paints strips under both bars. Older WebViews get the insets as padding and the cream window background shows behind the bars. Fixed top/bottom UI must add `var(--sat)`/`var(--sab)`. The 3-button nav bar scrim is off. No `statusBarColor`/`navigationBarColor` in `styles.xml` and no StatusBar plugin (Android 15 deprecated those calls); Play may still list androidx's own `EdgeToEdge`, which uses them below Android 15 |
| Code shrinking | Release builds run R8 (`proguard-android-optimize.txt`): shrinking, optimisation and obfuscation of the Java/Kotlin side, for Play's DEX optimisation check. Capacitor's consumer rules keep the plugin classes the bridge finds by name; `proguard-rules.pro` keeps `@JavascriptInterface` methods and line numbers. The Crashlytics Gradle plugin uploads the mapping file on each release build (needs network), and the bundle carries it for Play. Debug builds aren't minified |
| Backups & screen | `allowBackup="false"`, plus `res/xml/data_extraction_rules.xml` (Android 12+) and `backup_rules.xml` (11 and earlier) excluding every domain, so neither Google backups nor phone-to-phone transfers copy the WebView's data (mirror, Firestore cache, sign-in). `MainActivity` sets `FLAG_SECURE` in release builds (`BLOCK_SCREEN_CAPTURE`): no screenshots, recordings or recent-apps preview. Debug and test builds leave capture on for store screenshots (audit M11). On from 1.15.2, the launch build; off from 1.7.0 to 1.15.1, but for a day in 1.11.0, so testers could take screenshots. `scripts/check-app-updates.mjs` keeps it on |
| Test build | `npm run android:qa` (`scripts/build-qa.mjs`) builds the `qa` build type: id `com.wallette.app.test`, named "Wall-ette Test", so it installs next to the Play app on a phone or emulator. Its web code is built with `__QA_BUILD__` on, so it opens without the app lock and doesn't lock when you leave it unless Self → Account → Lock after you leave is given a time (it starts at Never); sign it in with a made-up account (Google sign-in isn't set up for it). The script leaves `QA_BUILD` next to the web code in `assets/public`, and `preReleaseBuild` stops while it's there, so a release can't pack the lock-free code: `npm run android` builds the regular code again. Its `src/qa/google-services.json` (gitignored) is made from the app's own by `scripts/qa-google-services.mjs`. Debug-like builds also read a notification posted with `adb shell cmd notification post -t <title> wallette-test:<package> <text>` as that package's, to try the reader without a payment app |
| Invite links (App Links, from 1.8.0) | `https://wall-ette.com/app/join/<CODE>` opens the app straight away when it's installed: an `android:autoVerify="true"` intent filter for that path, and `android/assetlinks.json` served at `wall-ette.com/.well-known/assetlinks.json` (`scripts/build-hosting.mjs` copies it; firebase.json no longer leaves out dot folders) naming `com.wallette.app` with the SHA-256 of Play's app signing keys (three: the key is "Quantum-ready") and the upload key, and `com.wallette.app.test` with the PC's debug key (read from Firebase's Android app and the debug keystore, 29 Nov 2026). From 1.9.0 the same filter takes `https://wall-ette.com/app/family/<CODE>`, a family link (`services/familyInvites.ts` `familyCodeFrom`). The `wallette://join/` filter stays for older links; Capacitor's `appUrlOpen` hands a Hub link to `services/hubInvites.ts` and a family link to the family page. A new signing key means a new fingerprint here and a hosting deploy. Checked by `scripts/check-app-links.mjs`; on a phone, `adb shell pm get-app-links com.wallette.app`. **iPhone (from 1.13.0, Universal Links):** `App.entitlements` asks for `applinks:wall-ette.com`, and `ios/apple-app-site-association` (served at `/.well-known/apple-app-site-association` as JSON, copied by `build-hosting.mjs`) names `2FX9LY64Z7.com.wallette.app` for `/app/join/*` and `/app/family/*` only; the same `appUrlOpen` path reads them. The upload run checks the profile allows Associated Domains and the file's team is `APPLE_TEAM_ID` (docs/IOS.md) |
| Phone notifications | `@capacitor/local-notifications` (from 1.5.6): one channel, "Bills and budgets" (importance default, private on the lock screen), the status-bar icon `res/drawable/ic_stat_wallette.xml`. Inexact alarms only (`isExactNotification: false`); the manifest removes the plugin's `SCHEDULE_EXACT_ALARM`, so Android never shows the "Alarms & reminders" screen. `POST_NOTIFICATIONS` is asked for when the switch in Self → Alerts and limits is turned on |
| Versioning | versionCode 22 · versionName 1.9.0 (1.5.9, versionCode 17, never went to Play), set only in `android/app/build.gradle`; `vite.config.ts` reads both into `__APP_VERSION__`/`__APP_BUILD__` for the web code (and stops the build if they're missing) |
| Updates | Google Play in-app updates (`services/appUpdates.ts`; rules in `services/appUpdatePolicy.ts`), checked each time the main screen appears and when the app comes back to the front after 15 minutes. **From 1.10.0 every update Play offers is required:** Google's full-screen update, a blocking "Time to update" screen if the user backs out (the store page when the full-screen update can't start), and a restart before use once one has downloaded. It only blocks when Play actually offers an update, so offline phones, a staged rollout and copies not from Play fail open. Builds up to 1.9.0 still go by `config/app.androidMinVersionCode` (or in-app update priority 4+), so raising it is how they're made to update; 1.10.0 no longer reads it. Each check records what Play answered (`finding`: latest, available, downloading, ready, not-from-play, not-allowed, unavailable), which Account → About's **Check for updates** shows. While the app is closed, `UpdateCheckJob.java` (a persisted JobScheduler job, every 12 hours with a connection) asks Play itself and posts "Update Wall-ette" once per new versionCode, opening the Play page; it takes it back once nothing is newer. Debug and test builds can fake Play's answer (`--ei fakeUpdate <code>` on `am start`, then `cmd jobscheduler run -f <package> 7310`). Notification permission (Android 13+) is asked once, after "What's new" (`components/app/NotifyAskSheet.tsx`), and Account → Alerts → App updates asks on request. The web app compares its build id (`__WEB_BUILD__`) with `/app/version.json` (written by `vite.config.ts`, served `no-cache`) at start, on focus and every 30 minutes, and covers a tab from before a deploy with a Reload screen (`services/webVersion.ts`). "What's new" (`services/releaseNotes.ts`) shows once after an update, never on a new install. **iPhone (from 1.13.0):** no in-app updates, so `checkAppStore()` asks Apple's lookup (native `CapacitorHttp`, `country=in`) which version the App Store lists; a newer one gets the same blocking screen, whose button opens the App Store page (the id from the lookup), unless it needs a later iOS than the phone has (`planAppStore`; the iOS version comes from the user agent, which WebKit freezes at 18.6+ from iOS 26, so a minimum above that never blocks). Findings add `not-on-store` (TestFlight before the App Store release) and `needs-newer-ios`. iPhones get no update notifications (the App Store updates apps itself), so neither the notification ask nor Alerts → App updates shows there. Checklist: `docs/PLAY_SUBMISSION.md` §9; tests: `scripts/check-app-updates.mjs`, harness `update-check.cjs` |

**iOS (parked):** `npm run ios` + `patch-ios.ps1` prepare the Xcode project; a manual-trigger
GitHub Actions workflow (`ios-build.yml`) produces an unsigned IPA on free macOS runners for
sideloading. Dormant by decision — Android + web are the active targets.

---

## 7. Build, deploy & distribution

- **Android:** Google Play only. `npm run android:bundle` builds the signed AAB, uploaded in
  Play Console; `docs/PLAY_SUBMISSION.md` §9 is the per-release checklist. The website APK
  is retired: any new one would be `com.wallette.app` signed with the old key, which
  blocks installing the Play version.
- **Website and Firestore rules:** `npm run build`, then
  `npx firebase-tools deploy --only hosting,firestore:rules`. `npm run deploy` builds and
  deploys the website alone. wall-ette.com is Firebase Hosting; the Cloudflare Worker
  `wall-et` (`wrangler.jsonc`, July) is not the site, and `wrangler deploy` updates only
  that Worker.
- **`ship.ps1` is retired** (it exits at once) until audit item 14 reworks it; it used to
  build and host the APK, deploy, install on the phone and `git add -A` + push.

Web visitors on Android get an install banner (`AndroidInstallBanner`, UA-gated, dismissal
remembered) that opens Google Play, shown only once `PLAY_LISTING_PUBLIC` in
`utils/site.ts` is true. iOS/desktop visitors see nothing.

Dev loop: `npm run dev` (Vite on port 8080) · `npm run build` · `npm run android:build` (debug APK).

---

## 8. Security posture

- Per-UID Firestore rules; offline cache cleared on uninstall, sign-out and account deletion,
  kept out of Android backups and device transfers, and, on the web, kept only on a computer
  they've said is their own. Release builds block screen capture.
- Biometric unlock (fingerprint/face, PIN/pattern fallback) at cold start and session re-lock;
  unlock attempts recorded to a per-user security log.
- Account recovery: password-reset panel on the login screen (says when no account uses the
  address, suggests fixes for mistyped mail domains, 30 s resend cooldown; shared logic in
  `services/passwordReset.ts`), a reset link on the lock screen, and in-app password change in
  Self → Security gated by fresh reauthentication with live strength rules. Firebase's
  password policy holds new passwords to the sign-up rules.
- Statement parsing is fully client-side; documents are never uploaded.
- No secrets in the repo: `.env` intentionally empty (documented no-secrets policy — `VITE_*`
  vars are public by nature), keystore lives in gitignored `private/`, and git history was
  scrubbed of statements/keys with `git-filter-repo` (July 2026).
- Firebase web config in `services/firebase.ts` is a public identifier by design, secured by rules.

### When the web loads Google's sign-in script (from 1.15.2)

Google's and Apple's windows open with a script from `apis.google.com` and a hidden page of
ours (`/__/auth/iframe`). Safari and phones' browsers refuse a window that opens after a wait,
so there Firebase loads both as any page opens, and can't say who's signed in until they have
arrived: with `apis.google.com` silent, the web app stayed on its loading screen.
`services/signInWindow.ts` (the website has the same file) makes Firebase's helper wait:

| | Chrome, Edge and Firefox on a computer | Safari, and phones' browsers |
|---|---|---|
| Any page; an open wallet | nothing | nothing |
| A Google or Apple button is on the screen | nothing | loads it |
| The tap | loads it, then the window opens | the window opens |

The buttons are on the website's `/signin` and `/signup`, on the web app's sign-in screen, and,
for someone who signs in with Google or Apple, on the lock, two-factor's "Confirm it's you" and
Delete account. A screen that opens a window calls `useSignInWindow` while its button shows. If
the browser refuses a tap that came before the script did, the message says the window wasn't
ready and to tap again. It leans on two names inside Firebase, so `check-sign-in-window` runs
Firebase's own code and fails if an update changes them. The phone apps never load the script.

Tried on 26 Dec 2026 in Chrome, Firefox and Safari's engine, at computer and phone size, up to
Google's and Apple's real pages, and with a made-up Google account through signing up, the lock,
two-factor and deleting the account. Not yet with a real account, or on a real Mac or iPhone.

### What browsers are told about wall-ette.com (from 1.15.2)

Rules that browsers hold the website and the web app to, in two places:

- **Headers on every address** (`firebase.json`, the `**` entry). No other site can show ours
  inside its own (`frame-ancestors`, `X-Frame-Options`); forms go only to us; no plug-ins and
  no changed base address; a file is only what it says it is; another site learns that
  someone came from wall-ette.com, not from which page; a site that opened ours can't steer
  its tab, while the sign-in windows we open still answer; no page may ask for the camera,
  the microphone, where someone is, payments or the sensors. HTTPS only
  (`Strict-Transport-Security`) is Firebase Hosting's own.
- **Rules in every page** (`scripts/page-rules.mjs`, written in by `npm run build:hosting`):
  what the page may run, load and send to. Only our own files run, and Google's script for
  the sign-in windows; a script written into a page (each page of the website carries its data
  in one) runs only if its fingerprint is in that page's rules. The website may ask Firebase
  Authentication and Firestore; the web app also our server and the exchange rates. A page
  that couldn't work under its rules (an `onclick`, a script from elsewhere) stops the build.

**Anything new that the web loads or asks (an address, a script, a picture, a frame, a
payment page) goes in `page-rules.mjs` too**, or browsers refuse it; `check-headers` compares
the lists with the code. reCAPTCHA would need adding, if it's ever switched on in Firebase.

- Firebase serves its own sign-in pages (`/__/auth/…`) without our headers (seen on 26 Dec
  2026), so they keep their own.
- A statement or summary opened to print is a page of its own that lives by the web app's
  rules, which name its one script (`utils/printPage.ts`).
- Browsers may report two things as refused, on purpose: when Firestore can't be reached, its
  code asks google.com for a tiny picture to tell why, and Google's script tells Google about
  itself. Nothing depends on either.
- They can't stop a page that was tampered with from sending someone to another address. The
  Android and iPhone apps carry their own files and have no such rules.
- Tried on 26 Dec 2026 with made-up data in Chrome, Firefox and Safari's engine, at computer
  and phone size: every page and form of the website; imports, reports, files, printing,
  Wrapped and two-factor's QR code in the web app; and Google's and Apple's real windows, up
  to signing in. After the first deploy with them, sign in once with Google and once with
  Apple on the web.

---

## 9. Repository layout

```
/
├── App.tsx                # Shell: screen switch, gestures, lock, back handling
├── components/            # Screens + UI by area (1.15.0): account, app, data, home, pulse, vault,
│                          #   family, hub, import, review, shared, ui, charts
├── context/               # AuthContext, WalletContext, Profiles, Family, Shared
├── services/              # firebase, parsers, analytics, stores; ledger/ (books and reports),
│                          #   documents/ (card, lender, CAS and AIS readers)
├── functions/             # Cloud Functions (plans, Hub, family, shares, hand-overs)
├── site/                  # wall-ette.com (the website); scripts/build-hosting.mjs adds the web app at /app
├── utils/                 # theme engine, biometric, exportFile, log, currencyUtils
├── public/                # favicon, terms.html, privacy.html (deployed statics)
├── android/               # Capacitor Android project (signing via key.properties / upload.properties)
├── ios/                   # Capacitor iOS project (from 1.11; docs/IOS.md)
├── .github/workflows/     # ios-build.yml (check builds on main; TestFlight uploads from beta)
├── scripts/               # check-*.mjs (the checks), build and admin tools
├── docs/                  # Living docs (this file) + docs/archive/ for historical reports
├── private/               # NEVER committed: statements, keystore, old builds
└── ship.ps1               # Old release pipeline, retired for now (§7)
```

---

## 10. Known limitations & roadmap

- **First sign-in on a device** — up to 1.5.9, about a minute on the emulator for a wallet of
  2,700 entries: Firestore's on-device cache stored each entry as its own document (about
  16,000 IndexedDB operations). 1.6.0 stores entries by month (§5), about 30 documents for that
  wallet. The cost: a change to one entry sends its whole month document (tens of KB) to each
  device listening.
- **Two-factor sign-in** — authenticator apps only, no backup codes: a lost app means writing
  from the account's email (the owner removes the factor with `scripts/mfa-admin.mjs`).
- **iOS** — pipeline exists, product decision parked.
- **Android system bars** — follow the theme on every version with WebView 140+; with an
  older WebView they stay cream (Capacitor pads the page there).
- **Bank coverage** — IDFC FIRST (PDF + Excel), HDFC (Excel) and Kotak, Saraswat, Union Bank
  and SBI PDFs are read in their own layouts; other banks fall back to the generic
  balance-delta parser. HDFC PDFs saved with "Print to PDF" have no text: import the Excel.
- **Play Store** — submission checklist in `docs/PLAY_SUBMISSION.md`: Play App Signing with
  a new upload key (the old keystore was exposed, audit C2); the build is wired for it, the
  key itself is created by hand.
