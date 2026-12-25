# Wall-ette on iPhone

The iPhone app is the same app as Android's: the web code in a Capacitor 8
iOS project (`ios/`, Swift packages, no CocoaPods). It is built on GitHub's
Mac machines, since there is no Mac (`.github/workflows/ios-build.yml`), and
published on the App Store by SERNET Financial Services, whose Apple account
it uses (decided 1 Dec 2026). The plan and the App Store rules behind it are
in the project doc "Plan iPhone launch".

## What's in the project

- **Bundle ID** `com.wallette.app`, the same as the Play package. Display name
  "Wall-ette". iPhone only for now (no iPad layouts or screenshots).
- **Version:** the same as Android's, from `android/app/build.gradle`
  (`versionName`); the build number is `versionCode.run`, for example 25.3,
  so every cloud build of a version is new to App Store Connect.
- **Info.plist:** Face ID's reason, standard encryption only
  (`ITSAppUsesNonExemptEncryption` false, so TestFlight asks nothing about
  export compliance), arm64; Google's URL scheme once its iOS client exists.
- **Entitlements** (`ios/App/App/App.entitlements`): Sign in with Apple.
- **Privacy manifest** (`ios/App/App/PrivacyInfo.xcprivacy`): no tracking;
  UserDefaults (CA92.1) and file timestamps (C617.1), used by the sign-in and
  Filesystem plugins.
- **Not in git:** `ios/App/App/public` and `capacitor.config.json` (made by
  `npx cap sync ios`), and Firebase's `GoogleService-Info.plist`.
- `npm run ios` builds the web code and syncs the project; `npx cap sync ios`
  works on Windows and Linux too. Building the app itself needs macOS.

## What differs on iPhone (utils/platform.ts IS_IOS / IS_ANDROID)

- **Payments from your apps:** Android only. iPhones don't let apps read other
  apps' notifications or messages, so the iPhone app doesn't offer or mention
  it: not in Import, onboarding or what Free holds (from 1.15.2).
- **No other platform's name** (from 1.15.2): Apple allows none in an app
  (guideline 2.3.10). `scripts/check-iphone-words.mjs` draws the screens whose
  words differ and reads them. One place keeps it on purpose: a member whose
  plan Google Play bills is told so, because that's where they cancel it.
- **Share to Wall-ette:** Android only (it was already gated on Android).
- **Paid plans** (from 1.15.1): bought through the App Store (StoreKit 2,
  `@capgo/native-purchases`), not Google Play; see "App Store
  subscriptions" below. Redeeming codes and student access aren't in the
  iPhone app (Apple's guideline 3.1.1: only in-app purchase may open paid
  features); a plan got that way on Android or the web works on iPhone.
- **Updates** (from 1.13.0): iPhones have no in-app update, so the app asks
  Apple's lookup (`itunes.apple.com/lookup?bundleId=com.wallette.app&country=in`,
  through native HTTP) which version the App Store lists in India: at
  start-up, after an unlock, and back in front after 15 minutes. A newer
  version blocks the app with "Time to update", whose button opens
  Wall-ette's App Store page (its id comes from the same lookup): every
  update is required, as on Android. It never blocks when the newer version
  needs a later iOS than the phone has (Apple's `minimumOsVersion`). The
  phone's iOS comes from the user agent, which WebKit freezes at 18.6 or
  18.7 from iOS 26, so a minimum above that never blocks and the App Store
  decides. Before the App Store lists Wall-ette, Account → About says so
  and nothing blocks; a TestFlight build ahead of the store counts as the
  latest. Apple's lookup can trail a release by some hours, so the block
  starts a little after it. Rules: `planAppStore` in
  `services/appUpdatePolicy.ts`, tested by `scripts/check-app-updates.mjs`.
  No update notifications: the App Store updates apps by itself.
- **Opening a statement from another app** (from 1.13.0): Files, Mail,
  WhatsApp and the like offer Wall-ette for PDF, Excel and CSV files
  (`CFBundleDocumentTypes` in Info.plist, as a viewer, not their main app).
  iOS hands over a copy in the app's Documents/Inbox (not opened in place);
  the import screen reads it and deletes it (`services/incomingStatement.ts`).
  Android does the same through Open with and Share.
- **Invite links** (from 1.13.0, Universal Links): a Split or family invite,
  `https://wall-ette.com/app/join/<CODE>` or `/app/family/<CODE>`, opens the
  iPhone app when it's installed, as on Android. The app asks for
  `applinks:wall-ette.com` (App.entitlements); wall-ette.com serves
  `ios/apple-app-site-association` at `/.well-known/` as JSON (the hosting
  build copies it, next to `assetlinks.json`), naming `2FX9LY64Z7.com.wallette.app`
  for those two paths only, so the rest of the site and the web app stay in
  the browser. Capacitor hands the link to `appUrlOpen` and `getLaunchUrl`,
  which App.tsx already reads for Android. iPhones fetch the file through
  Apple's servers when the app is installed or updated, so the hosting
  deploy goes first; Apple's copy:
  `https://app-site-association.cdn-apple.com/a/v1/wall-ette.com`. An
  upload run stops if the profile doesn't allow Associated Domains or the
  file names another team than `APPLE_TEAM_ID`. Checked by
  `scripts/check-app-links.mjs`, also in the cloud build. A link opened from
  wall-ette.com itself stays in Safari: iOS opens apps only from links in
  other apps and sites.
- **Phone notifications:** work; Android's notification channel is skipped.
  The app doesn't ask on its own: the "Know when to update" sheet and
  Alerts → App updates are about Android's update notifications, so they
  don't show on iPhone (from 1.13.0), and Alerts → Phone notifications asks
  iOS when it's switched on.
- **App lock:** on iPhone the app locks when it goes to the background
  (`pause`), not when it's only inactive, because Face ID, Control Center
  and banners make it inactive too.
- **Crash reports** (from 1.13.0): in the app when the cloud build has the
  optional `IOS_GOOGLE_SERVICE_INFO` secret (set-up step 7), and off until
  someone turns them on (from 1.15.2; `FirebaseCrashlyticsCollectionEnabled`
  is false in Info.plist). The workflow
  writes Firebase's `GoogleService-Info.plist` from it (checking it's the
  file for `com.wallette.app`), the Xcode build phase "Firebase file (crash
  reports)" copies it into the app, and the web code is built with
  `__IOS_CRASH_REPORTS__` (vite.config.ts); the build steps check the app and
  the web code agree, since Crashlytics stops the app if it's called without
  the file. After an upload's archive, Crashlytics' `upload-symbols` sends
  the native symbols (best effort). The Crashlytics plugin starts Firebase
  itself. Without the secret: no file, crash reports off, and the switch in
  Account hidden, as before.
- **The app switcher** (from 1.13.0): it shows the splash screen instead of
  the wallet. `SceneDelegate.swift` covers the window as the app stops being
  active (the app switcher, Control Center, a call, Face ID's sheet) and
  fades the cover out when it's active again, after a moment for the lock
  screen to draw (`coverInAppSwitcher`). Android's FLAG_SECURE
  (`BLOCK_SCREEN_CAPTURE`, on from 1.15.2) also stops screenshots, which
  iPhones don't let an app do.
- **Sign in with Apple and Google** (from 1.12.0, below): both or neither.
  Google shows on iPhone only beside Apple (App Review Guideline 4.8), so
  until Sign in with Apple is set up (`APPLE_SIGN_IN_ON`) and Google's iOS
  client exists (`GOOGLE_IOS_CLIENT_ID`, both in `services/socialLogin.ts`),
  iPhone signs in with email only. Apple's button comes first on iPhone,
  Google's first elsewhere. Android never offers Apple: an account made with
  Apple signs in there with its email, after setting a password with Forgot
  password (Apple's relay forwards the email).
- **Spacing at the top and bottom** (`html.platform-ios`, set by
  `markPlatform()`; rules in index.html): iPhones' insets are taller than
  Android's (59-62pt under the clock on Dynamic Island iPhones, 34pt at the
  bottom with the home indicator in its lower half). So page headers
  (`.page-head`) start 8px under the status bar instead of 20-24px and
  scroll with the page, the bottom bar sits 8pt into the bottom inset
  (`--nav-bottom`) instead of 24px above it, toasts follow the bar, and the
  page doesn't rubber-band. Seen on an iPhone 16 Pro (iOS 27) in the first
  TestFlight build: the bar floated 58pt up and titles sat 28pt under the
  status bar.

## The cloud build

- **Every push to `main`:** a check build for the simulator, unsigned.
  Needs no secrets; shows within about 15 minutes whether iOS still builds.
- **A push to `beta` that raises versionCode:** the signed build, uploaded to
  TestFlight, as Android's build goes to Play's testing (docs/RELEASE.md:
  every release goes to all three together). Other pushes to beta are check
  builds (`scripts/ios-beta-version.sh`).
- **Actions → "iOS build" → Run workflow**, with **Use workflow from:
  `beta`** and Upload to TestFlight ticked: the same upload by hand (web
  code, `cap sync`, a signed archive, App Store Connect), for when GitHub had
  no free Mac for the push.
- **Secrets** step, first in an upload run: names every missing or
  mistyped secret at once, by its GitHub name (`IOS_DIST_P12`, not the
  shorter names the signing step used before), and stops in seconds
  instead of after the build.
- **Mac** in the same box: `xcode-27` by default (Apple chip, Xcode 27,
  the iOS 27 SDK that App Store Connect requires from April 2027; builds
  made with Xcode 26 get warning 90725 until then). `macos-26` (Apple chip)
  and `macos-26-intel` (a separate pool of Intel Macs) have Xcode 26: if a
  run fails with "The job was not acquired by Runner of type hosted", GitHub
  had no free Mac there, so run it again or pick another, until April 2027.
  The Xcode step names the SDK and warns when it's older than 27. A push's
  check build and an upload run don't cancel each other. `scripts/ios-signing.py` sets manual signing on the app
  target's Release build on the runner only (Swift package targets take no
  profile). The keychain made for the run is deleted at the end.
- Free in a public repository. Secrets are encrypted by GitHub and masked in
  logs; nothing secret is in the repo.

## One-time set-up (owner, in SERNET's Apple account)

1. **App ID.** developer.apple.com → Certificates, Identifiers & Profiles →
   Identifiers → + → App IDs → App. Explicit bundle ID `com.wallette.app`,
   description "Wallette" (letters only: the description field turns down
   some punctuation). Tick **Sign in with Apple** and **Associated Domains**
   now: both are needed before the App Store, and with them on the App ID
   from the start the profile in step 3 needn't be made again later (a
   profile may carry capabilities the app doesn't use yet). Keep "Enable as
   a primary App ID"; leave everything else as it is (In-App Purchase comes
   on by itself). The "Finish Setting up Sign in with Apple" panel's later
   steps (a Services ID for the web app, a key so Firebase can revoke Apple
   tokens when an account is deleted, email sources) are in "Sign in with
   Apple and Google", below.
2. **Distribution certificate.** Make a signing request on the PC, in
   **PowerShell**, in a folder outside the repo such as
   `C:\Users\ADMIN\Documents\apple-signing`. Not Git Bash: it rewrites the
   `/emailAddress=...` subject as a Windows path, and its terminal can hang
   at openssl's password prompt. Git for Windows' openssl (3.5, with the
   legacy provider) isn't on PowerShell's PATH (Git adds only its `cmd`
   folder), so point to it first, once per PowerShell window:
   ```
   Set-Alias openssl "C:\Program Files\Git\mingw64\bin\openssl.exe"
   openssl req -new -newkey rsa:2048 -noenc -keyout wallette_dist.key -out wallette_dist.csr -subj "/emailAddress=YOUR_APPLE_ACCOUNT_EMAIL/CN=SERNET Financial Services/C=IN"
   ```
   Certificates → + → **Apple Distribution** → upload `wallette_dist.csr` →
   download `distribution.cer`. Then make the .p12 (pick a password when
   asked):
   ```
   openssl x509 -inform DER -in distribution.cer -out distribution.pem
   openssl pkcs12 -export -legacy -inkey wallette_dist.key -in distribution.pem -name "Apple Distribution" -out wallette_dist.p12
   ```
   If `-legacy` isn't accepted, use
   `-certpbe PBE-SHA1-3DES -keypbe PBE-SHA1-3DES -macalg sha1` instead (the
   Mac's keychain reads only the older format). Keep the `.key` and `.p12`
   private; they never go into the repo.
3. **Profile.** Profiles → + → Distribution → **App Store Connect** → App ID
   `com.wallette.app` → the certificate from step 2 → name it
   `Wall-ette App Store` → download the `.mobileprovision`.
4. **The app in App Store Connect.** appstoreconnect.apple.com → Apps → + →
   New App: iOS, the name (must be unique on the App Store; try "Wall·ette",
   then "Wall-ette"), English, bundle ID `com.wallette.app`, SKU
   `wallette-ios`. Uploads go to this record.
5. **API key.** Once per account, SERNET's **Account Holder** turns the API
   on: Users and Access → Integrations → Request Access → agree → Submit
   (Apple reviews these case by case). Then, as Account Holder or Admin:
   Users and Access → Integrations → App Store Connect API → Team Keys → + →
   name "GitHub Actions", access **App Manager** → download the `.p8`
   (downloadable once) and note the Key ID and the Issuer ID.
6. **Team ID.** developer.apple.com → Account → Membership details.
7. **GitHub secrets.** The repo → Settings → Secrets and variables → Actions
   → New repository secret, one for each:

   | Secret | What goes in |
   |---|---|
   | `APPLE_TEAM_ID` | The team ID (10 letters and digits) |
   | `ASC_KEY_ID` | The API key's Key ID |
   | `ASC_ISSUER_ID` | The Issuer ID |
   | `ASC_KEY_P8` | The `.p8` file's text (open it in Notepad, copy all) |
   | `IOS_DIST_P12` | The `.p12` as base64 (below) |
   | `IOS_DIST_P12_PASSWORD` | The password chosen in step 2 |
   | `IOS_APPSTORE_PROFILE` | The `.mobileprovision` as base64 (below) |

   Copied to the clipboard in PowerShell, from the folder in step 2 (the
   `.p8` as text, the other two as base64):
   ```
   Get-Content -Raw .\AuthKey_*.p8 | Set-Clipboard
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\wallette_dist.p12")) | Set-Clipboard
   [Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path .\*.mobileprovision).Path)) | Set-Clipboard
   ```
   With Windows clipboard history on (Win+V), delete those entries after.

   Optional, for crash reports (from 1.13.0): **`IOS_GOOGLE_SERVICE_INFO`**,
   Firebase's file for the iOS app as base64. Firebase console → Project
   settings → General → Your apps → the iOS app `com.wallette.app` →
   download `GoogleService-Info.plist` (outside the repo), then in that
   folder:
   ```
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\GoogleService-Info.plist")) | Set-Clipboard
   ```
   The next build sends crash reports; the workflow stops with a message if
   the file is for another app.
8. **Ship** as docs/RELEASE.md says: a push to `beta` that raises versionCode
   uploads to TestFlight. To upload by hand: Actions → iOS build → Run
   workflow → Use workflow from: `beta` → Upload to TestFlight ticked.
9. **TestFlight.** When Apple has processed the build (minutes to an hour):
   App Store Connect → the app → TestFlight → Internal Testing → a group with
   yourself (people in the App Store Connect team, up to 100). On the
   iPhone: install TestFlight from the App Store, accept the invite, install
   Wall-ette. External testers (anyone else, up to 10,000) need a short beta
   review, a privacy policy link, a description and "What to Test".

## Sign in with Apple and Google (1.12.0)

In the code: `services/appleSignIn.ts` (Apple's sheet on iPhone through
@capgo/capacitor-social-login, Firebase's popup on the web),
`services/socialLogin.ts` (the plugin, and where each way is offered),
`components/ui/AppleButton.tsx`, and Apple beside Google in sign-in, the lock
screen, two-factor sign-in and Delete account. The iPhone app asks for Sign in
with Apple in `ios/App/App/App.entitlements` (`CODE_SIGN_ENTITLEMENTS` on the
App target), and `capacitor.config.ts` lists Apple so the plugin allows it.

How it works:

- **iPhone:** each sign-in makes a random nonce; Apple gets its SHA-256 and
  writes it into the identity token, Firebase gets the nonce and checks them
  (`utils/sha256.ts` has a plain SHA-256 for pages without Web Crypto). Apple
  gives the name on the first sign-in only, outside the token, so the app
  saves it as the display name.
- **Web:** Firebase's popup, through the Services ID; Firebase keeps the name.
- **Deleting an account** (Guideline 5.1.1(v)): an account with Apple confirms
  with Apple even if it has a password. That sign-in hands back a one-time
  code (iPhone, valid five minutes) or an access token (web), and just before
  the account goes, Firebase revokes it with Apple (`revokeAppleAccess`). The
  JavaScript SDK revokes access tokens only, so the code goes to Firebase's
  `accounts:revokeToken` endpoint as Firebase's iOS SDK sends it. Best effort:
  the account is deleted either way. On Android the delete sheet says where
  to stop it instead (iPhone Settings → your name → Sign in with Apple).
- **The website** (`site/src/lib/provider-sign-in.ts`,
  `SignInButtons.tsx`) has the same buttons and its own `APPLE_SIGN_IN_ON`.
- **The button** follows Apple's rules for an app's own Sign in with Apple
  button: black on light themes and white on dark ones, Apple's logo files
  unaltered ("Left-aligned, Medium", with the button's black or white built
  in, so the colour doesn't change on hover), the logo file as tall as the
  button, a title from Apple's three ("Continue with Apple" here) at 43% of
  the height in the system font, and at least 8% of the width free at its
  end. Both sign-in buttons are 44px tall, Apple's usual height; on a narrow
  phone the title shrinks a little to keep the margin (`.apple-btn-title`).

Set-up, once (owner; done 1 Dec 2026):

1. **Firebase, the iPhone app:** Project settings → General → Add app → iOS,
   bundle ID `com.wallette.app`. Firebase makes the iOS OAuth client; its
   `CLIENT_ID` (public) goes into `GOOGLE_IOS_CLIENT_ID`, and in the same
   change its reversed form (`com.googleusercontent.apps.…`) into
   `ios/App/App/Info.plist` as a URL scheme (`CFBundleURLTypes`): without it
   Google's SDK stops the app at the button. `scripts/check-sign-in.mjs`
   checks the two agree, and the cloud build runs it. The downloaded
   `GoogleService-Info.plist` stays private (gitignored).
2. **Apple, a Sign in with Apple key:** Keys → + → Sign in with Apple →
   Configure → primary App ID Wallette. Download the .p8 once and note the
   Key ID. It stays with the owner, never in the repo.
3. **Apple, a Services ID** for the web: Identifiers → + → Services IDs,
   `com.wallette.app.signin`, Sign in with Apple → Configure: primary App ID
   Wallette; domains `wall-ette.com` and `wall-e-7a113.firebaseapp.com`;
   return URLs `https://wall-ette.com/__/auth/handler` and
   `https://wall-e-7a113.firebaseapp.com/__/auth/handler` (the app's
   authDomain is wall-ette.com, `services/firebaseConfig.ts`).
4. **Firebase, the Apple provider:** Authentication → Sign-in method → Apple →
   Enable; the Services ID; under OAuth code flow the team ID, the Key ID and
   the .p8's text. Firebase needs the key to revoke tokens.
5. **Apple, email sources:** Services → Sign in with Apple for Email
   Communication → add `noreply@wall-e-7a113.firebaseapp.com`, so reset
   emails reach people who hide their address.
6. **The button's logo:** from developer.apple.com/design/resources (Sign in
   with Apple, "Logo-Sign-in-with-Apple.dmg"), the "Left-aligned - Medium"
   SVGs, white and black, as `public/brand/apple-logo-white.svg` and
   `apple-logo-black.svg`, and the same in `site/public/brand/`. Without them
   the button shows its title alone.
7. **Switch on:** `APPLE_SIGN_IN_ON = true` in `services/socialLogin.ts` and
   in `site/src/lib/provider-sign-in.ts` (on from 1.12.0).

The App Store profile must allow Sign in with Apple. One made after the App
ID had it does; if not, the cloud build stops at Signing and says so: in
Apple Developer → Profiles, open it, Edit, Save, download it again and update
`IOS_APPSTORE_PROFILE`.

To test (TestFlight and the web app): a new account with Apple, sharing the
email and hiding it (the name should appear in Account and Family); signing
in again; the lock screen and two-factor sign-in with Apple; Google on iPhone;
an email that already has an account ("Sign in the way you did before");
deleting a test account made with Apple, then iPhone Settings → your name →
Sign in with Apple should no longer list Wall·ette.

## App Store subscriptions (from 1.15.1)

Essential and Plus, monthly and yearly, as four auto-renewable subscriptions
in **one subscription group**, so Apple moves a member between them instead
of selling a second subscription. The same plans, prices and free month as
Google Play (docs/PLAY_SUBMISSION.md, 5c); a plan works on every device the
member signs in to, whichever store bills it. Apple's free month is a
calendar month (28 to 31 days) and Google Play's is 30 days, so from 1.15.2
each app says its own store's ("1 month", "30 days").

**How it works**
- The app (`services/billing.ts`): StoreKit's products `essential_monthly`,
  `essential_yearly`, `plus_monthly`, `plus_yearly`; the free month shows
  only while StoreKit says the Apple Account can still have it. A purchase
  carries an `appAccountToken` (a UUID made from the uid's SHA-256, never
  the uid), goes to `verifyApplePurchase` as StoreKit's signed transaction
  (JWS), and is finished only after the server has checked it. Restore
  purchases syncs with the App Store first (it may ask for the Apple
  Account password); the quiet check at start-up never does. Renewals and
  purchases made outside the app (Settings, Ask to Buy, offer codes) arrive
  as StoreKit updates and go the same way.
- The server (`functions/src/apple.ts`, `appleVerify.ts`, `index.ts`):
  every transaction, renewal info and notification is checked with Apple's
  App Store Server Library back to Apple Root CA - G3
  (`functions/certs/AppleRootCA-G3.cer`), for bundle id `com.wallette.app`,
  with Apple's online revocation check. Sandbox (TestFlight, App Review,
  sandbox testers) is accepted and marked as a test; Production also needs
  the app's Apple ID (`config/apple.appAppleId`).
  `appleTransactions/{originalTransactionId}` keeps the newest transaction
  and renewal info of each subscription and whose it is; the member's
  `apple` grant (`entitlements/{uid}/grants/apple`) comes from them.
  Ownership: bought with this member's account id, it's theirs (the last
  Wall·ette account to buy on an Apple Account takes its one subscription);
  bought with another's, it isn't; bought without one, the first to claim it.
- `appleNotifications`: App Store Server Notifications, version 2
  (renewals, changes, renewal turned off or on, billing problems and grace,
  lapses, refunds). Answers 400 to what can never pass the check, 503 to
  what might later (Apple sends it again for days).
- With the In-App Purchase key (optional, secret `APPLE_IAP_KEY`):
  `refreshPlan` reads an App Store subscription again when its end date has
  passed, and a referral month extends the App Store subscription by a
  month (Apple's renewal-date extension, at most twice a year), as Play's
  deferral does. Without the key a referral month comes as a grant, and the
  app sends its own signed transactions when a plan looks ended.
- Moving between plans: the group is ranked Plus yearly, Plus monthly,
  Essential yearly, Essential monthly. Apple then moves up (or to yearly)
  at once, refunding the unused part, and down at the next renewal, which
  matches `changeOf`, and the server records whatever Apple says. Moving
  down is open at any time on both stores (until 1.15.2 the app made Plus
  members wait a year, which Settings on the iPhone never did).
- A plan billed by Google Play isn't bought again on iPhone (and an App
  Store plan isn't on Android): the sheet says where to change it.
- Apple's required wording (guideline 3.1.2): the sheet shows each plan's
  name, period and price, the renewal terms (charged to the Apple Account,
  renews unless cancelled at least 24 hours before the period ends, where
  to cancel) and links to the Terms of Use and the privacy policy.

**App Store Connect (owner, in SERNET's account)**
1. Business → **Agreements**: the Paid Apps agreement active, with bank
   account and tax forms (SERNET is already a seller; check its status).
2. **App Store Small Business Program** (developer.apple.com/app-store/small-business-program):
   enroll as the Account Holder after the agreement; 15% instead of 30%.
   Apple adjusts proceeds 15 days after the end of the fiscal month in which
   it approves the enrollment, so enroll before the first sale.
3. Wall-ette → Monetization → **Subscriptions** → Create subscription group,
   reference name `Wall·ette plans`; group display name `Wall·ette`
   (App Store localization, English (U.K.) or the primary language).
4. In the group, four subscriptions (product ids can never be reused, so
   type them exactly):

   | Level | Reference name | Product ID | Duration | Price (India) |
   |---|---|---|---|---|
   | 1 | Plus yearly | `plus_yearly` | 1 year | ₹899 |
   | 2 | Plus monthly | `plus_monthly` | 1 month | ₹79 |
   | 3 | Essential yearly | `essential_yearly` | 1 year | ₹699 |
   | 4 | Essential monthly | `essential_monthly` | 1 month | ₹49, then ₹69 (below) |

   The owner's prices of 21 Dec 2026 ("Plan Free, Essential and Plus"):
   Essential yearly moved from ₹449 to ₹699 and Plus monthly from ₹99 to
   ₹79 in App Store Connect. Free needs no product.

   **Essential monthly is ₹49 for a member's first 12 paid months, then ₹69**
   (the owner, 25 Dec 2026). Google Play sells the two steps as one offer
   (PLAY_SUBMISSION.md, 5c). Apple allows one introductory offer per person
   in a group, and that's the free month, so here the second step is a price
   change, made in App Store Connect on two days:
   - **12 months after paid plans start:** ₹69, **preserving the price** for
     existing subscribers. People who start later pay ₹69.
   - **24 months after:** ₹69 for everyone. By then every member has had at
     least 12 months at ₹49 (the first ones 24: never less than they were
     told).
   A rise of ₹20 (41%) is under both limits past which Apple asks each member
   to agree (50%, and ₹500 in India, when this was written): it tells them 27
   days before the renewal. Members who pay by UPI
   AutoPay do have to agree, or their plan ends at that renewal. Check both on
   Apple's page, "Manage pricing for auto-renewable subscriptions", first.

   Each: availability India only (as the app), Family Sharing **off**, a
   localization (display name "Plus, yearly" and so on, description as
   wall-ette.com/pricing), and a review screenshot of the plans sheet with
   review notes ("Account → Membership → See plans"). Prices are settled
   just before production; if Apple has no price point at exactly that
   amount, pick the nearest and the app shows Apple's price.
5. On each subscription: **Introductory offer** → Free, 1 month, India,
   new subscribers (Apple allows one introductory offer per group per
   Apple Account, like Play's "never had any subscription").
6. Billing grace period: Subscriptions → Billing Grace Period → **16 days**
   (3, 16 or 28 can be chosen; all renewals; production and sandbox), so a
   failed payment doesn't end the plan at once. Play's grace period stays on
   too (5c).
7. App Information → **App Store Server Notifications**: Production and
   Sandbox URL `https://asia-south1-wall-e-7a113.cloudfunctions.net/appleNotifications`
   (or the URL `firebase deploy` prints for appleNotifications), **Version 2**.
   Until the move to Mumbai (1.15.2) it was the same address on `us-central1`.
   The first sandbox purchase on TestFlight then shows in the function's
   logs; a TEST notification (App Store Server API, "Request a Test
   Notification", with the key) logs "App Store test notification received".
8. App Information → General: copy the **Apple ID** (a 10-digit number) for
   `config/apple.appAppleId`.
9. Optional, for refresh and referral months: Users and Access →
   Integrations → **In-App Purchase** → generate a key; download
   `AuthKey_<KEY ID>.p8` (once only) and note the key id and the issuer id.
10. **App Privacy**: add Purchases → Purchase History, linked to the
    person, App Functionality (Play's Data safety already plans "Purchase
    history").
11. The version that first offers the subscriptions: on its page,
    "In-App Purchases and Subscriptions" → add all four (Apple reviews the
    first subscriptions only with an app version). Review notes: "Paid plans
    are on for the demo account: Account → Membership → See plans; purchases
    in review use the sandbox." The description gets a line: "Terms of Use:
    https://wall-ette.com/terms".

**Firebase (owner)**
1. `config/apple` in Firestore (server only; the rules give the app no
   access): `appAppleId` (number), and with the key `keyId` and `issuerId`
   (strings). In the console (Firestore → config → Add document → `apple`)
   or `node scripts/plans-admin.mjs apple --app-id <Apple ID> [--key-id <id> --issuer-id <id>]`.
2. The key, if made: `firebase functions:secrets:set APPLE_IAP_KEY --data-file AuthKey_<KEY ID>.p8`,
   then deploy the functions (a secret's new value reaches the functions at
   the next deploy). `refreshPlan` and `referralRewards` declare it, so a
   deploy asks for it until it's set: without a key yet, set it to the word
   `none` and the App Store parts that need it stay off.
3. Deploy `functions` (verifyApplePurchase, appleNotifications, and the
   changed refreshPlan, referralRewards and forgetPlan).

**Testing (TestFlight uses the sandbox: nothing is charged)**
- `node scripts/plans-admin.mjs tester <email>` for the TestFlight testers
  and the App Review demo account, so they see plans before `plansLive`.
- On the TestFlight build: buy Essential monthly (the free month, then
  renewals every few minutes in the sandbox), move up to Plus (at once),
  down to Essential (at renewal), turn renewal off in Settings, Restore
  purchases on a second iPhone or after reinstalling, and buy on a second
  Wall·ette account on the same Apple Account (it takes the subscription).
- Sandbox subscriptions renew a few times quickly and then stop; the plan
  then ends, as it would.
- Checks without Apple: `node scripts/check-apple-server.mjs` (the server's
  rules and signatures, with a made-up certificate chain) and
  `node scripts/check-billing.mjs` (the app's side).

## Before the App Store (later steps)

- **Crash reports on iPhone:** the `IOS_GOOGLE_SERVICE_INFO` secret
  (set-up step 7), before the build that goes to the App Store; App Privacy
  then lists crash data, as Play's Data safety does.
- **Policies:** the privacy policy and terms name SERNET Financial Services
  as the iPhone app's publisher (below), before external testers. A lawyer
  approved this wording and the under-18 terms on 3 Dec 2026; the website
  shows them from the deploy that follows.
- **The listing:** iPhone screenshots (6.9-inch, made-up data), App Privacy
  answers (as Play's Data safety), the age rating questionnaire, review
  notes and a demo login.

## Policy wording (approved by a lawyer, 3 Dec 2026)

For "Who we are" in the privacy policy, and the matching place in the terms:

> Wall·ette is built and run by Akshat Vora, an independent developer in
> Mumbai ("we", "us"). On the App Store, the iPhone app is published by
> SERNET Financial Services, which holds the App Store account and
> distributes the app for us. SERNET doesn't receive your data and has no
> access to your account or your financial records, and using Wall·ette
> doesn't sign you up for anything SERNET offers.

Points for the review: whether publishing makes SERNET a party to the iPhone
app's terms (Apple's standard licence names the publisher), whether SERNET's
own registrations (as a mutual fund distributor) set conditions on apps it
publishes, and how the Android app and the website (run by Akshat Vora)
are described next to it.
