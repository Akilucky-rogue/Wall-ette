# Wall-ette — Google Play Submission Guide

Everything needed to publish, in order. Items marked **[YOU]** need your account/judgment;
everything else is already prepared in the repo.

---

## 0. One-time accounts

- [x] **[YOU]** Google Play Console developer account (personal) — https://play.google.com/console — verified.
- [ ] **[YOU]** Trader status: Play Console → Manage account → Account details → About you. It covers every app on the account, not just Wall-ette, and can be changed later.
  - Recommended: **trader**. Paid memberships are planned, and Google counts payments you "receive or intend to receive" as a sign of trading.
  - On a personal account, a trader's phone number and address are shown on the store page to all users from 1 March 2027, and each app needs a terms link (`https://wall-ette.com/terms.html`).
  - To show business details instead: register the business, get a free D-U-N-S number, verify `wall-ette.com` as its website, then convert this account to an organization account (one way only).

## 1. Signing: a new upload key

The keystore in `private/` was exposed in an old pull request (audit C2), so Google Play gets a new upload key. The website APK still signs with the old key (`android/key.properties`). Since the app ID moved to `com.wallette.app`, old installs can't update in place anyway, so that key can be retired: sign website APKs with a new key, or link to Google Play once the app is live.

- [x] **[YOU]** Create the upload key outside the repo folder. keytool asks for a password: make it long, and save it in your password manager.
  ```powershell
  New-Item -ItemType Directory "$env:USERPROFILE\wallette-keys" -Force
  keytool -genkeypair -v -keystore "$env:USERPROFILE\wallette-keys\wallette-upload.jks" -alias upload -keyalg RSA -keysize 2048 -validity 10000
  ```
- [x] **[YOU]** `Copy-Item android\upload.properties.example android\upload.properties`, then set `storeFile` to the keystore's full path, with forward slashes, and both passwords (the same password, for keytool's default keystore type). The file is gitignored. Check it with `cd android; .\gradlew :app:signingReport -Pplay`: the release variant should show `wallette-upload.jks` and alias `upload`.
- [x] **[YOU]** Back up `wallette-upload.jks` somewhere other than this PC.
- When Play asks about **Play App Signing** during app creation: accept it. Google holds the app signing key and your keystore is only the *upload key*, so Play support can reset it if it's ever lost.

## 2. Build the AAB

```powershell
npm run android:bundle
```
Output: `android\app\build\outputs\bundle\release\app-release.aab`, signed with the upload key. The build stops with a message if `android/upload.properties` is missing.

It also needs `android/app/google-services.json`, the Android app's Firebase config for Crashlytics (from 1.5.5). The Android app `com.wallette.app` was registered in Firebase on 20 Nov. The file is gitignored like the signing files, and the build stops with the command to fetch it again:
```powershell
npx firebase-tools apps:sdkconfig ANDROID 1:881370415293:android:b9d1da6f023d700e1877d4 --project wall-e-7a113 --out android/app/google-services.json
```
The release build runs R8 (from 1.5.5), and the Crashlytics Gradle plugin uploads its mapping file, so the build needs a network connection. The bundle carries the mapping file for Play too: nothing to upload by hand under "Deobfuscation files".

Each upload must bump `versionCode` (and `versionName`) in `android/app/build.gradle`. Section 9 has the checklist for every update.

**Play Console notes on release 12 (1.5.4), 20 Nov:**
- *DEX code optimization below our threshold: Obfuscation 1%* (fix by Feb 2027): R8 is on from 1.5.5. The percentage updates once Play has analysed that release.
- *Edge-to-edge may not display for all users*: from 1.5.5 `MainActivity` calls `EdgeToEdge.enable`, as the note suggests.
- *Your app uses deprecated APIs or parameters for edge-to-edge*: the StatusBar plugin and the theme's bar colours that set them are gone in 1.5.5. androidx's own `EdgeToEdge` still calls the deprecated setters on Android 14 and older, so Play may keep naming `androidx.activity.EdgeToEdgeApi…`; that's Google's recommended code, and the note doesn't block releases.

## 3. Web address

The app, the privacy policy and the terms point to **wall-ette.com**. The contact email stays **akshatbvora@gmail.com**.

- [x] **[YOU]** Firebase console → Hosting → **Add custom domain** → `wall-ette.com`. DNS at GoDaddy: A `@` → `199.36.158.100`, TXT `@` → `hosting-site=wall-e-7a113`, CNAME `www` → `wall-e-7a113.web.app`.
- [x] **[YOU]** `www.wall-ette.com`, `wall-ette.in` and `www.wall-ette.in` added the same way, each **redirecting** to `wall-ette.com`.
- [x] **[YOU]** Firebase console → Authentication → Settings → **Authorized domains**: `wall-ette.com` and `www.wall-ette.com` added.
- [ ] **[YOU]** If the Firebase web API key is restricted to certain websites (Google Cloud console → APIs & Services → Credentials), add `https://wall-ette.com/*`.
- `https://wall-e-7a113.web.app` keeps serving the same site. Web users who move to the new address sign in again there, because browser storage is per domain.

## 4. Privacy policy and account deletion (prepared)

- Privacy policy: **https://wall-ette.com/privacy.html** → Play Console → App content → Privacy policy.
- Delete account URL (asked in the Data safety form): **https://wall-ette.com/privacy.html#delete**. That section describes deleting the account in the app (Self → Delete account & all data up to 1.5.5; Self → Account and security → Delete account and all data from 1.5.6) and by email.
- [x] **Website and Firestore rules deployed on 19 Nov** (`npm run build`, then `npx firebase-tools deploy --only hosting,firestore:rules`): the current privacy policy is live, and account deletion erases the security log (audit M3). Deploy the same way after changing either; `npm run deploy` does the website alone. Don't use `ship.ps1`, it's retired.
- [x] **Website deployed again on 20 Nov** (hosting only): the privacy policy of 20 Nov describes crash reports (Crashlytics), the product page no longer says "no trackers" and lists the banks Wall-ette reads, and the web app has the new Forgot Password and statement import.
- [x] **Website deployed again on 26 Nov** (hosting only): the privacy policy of 25 Nov lists payee rules and import receipts among the app settings, and the web app is 1.5.8.
- [x] **Data safety form and full description updated in Play Console on 20 Nov** to match sections 5 and 6, and saved. Not sent yet, so 1.5.5's review isn't pushed back.
- [ ] **[YOU]** Once 1.5.5 is approved: Publishing overview → **Send 2 changes for review** (Data safety, full description).
- The old APK at `/downloads/wall-ette.apk` is gone. The site's "Get the Android app" banner stays hidden until the Play listing is public (section 8).

## 5. Data safety form — answers that match the app

| Question | Answer |
|---|---|
| Does your app collect or share user data? | Collects: yes. Shares: **no** |
| Email address | Collected · App functionality (account management) · Not shared |
| Name (from 1.5.9) | Collected, **optional** (people who sign in with Google: Google sends their name and profile-picture address with the sign-in; kept in Firebase Authentication's sign-in record. From 1.8.0 anyone may type the name Wall·ette calls them, kept in their settings and used to tell their own transfers apart) · App functionality (account management; from 1.8.0 also personalization) · Not shared |
| Financial info → "Other financial info" | Collected (user-entered/imported transactions; from 1.5.9 also each bank account's opening balance, bank name and the last four digits of its number, to tell accounts apart; from 1.6.0 also payments read from payment and bank apps' notifications, once added: amount, day, payee, reference and the app; from 1.8.0 also accounts added by hand with a name and what they held that day, Cash and the day it was last counted, and the account each entry is in) · App functionality · Not shared |
| App activity → "App interactions" | Collected (unlock attempts: time and method, for the in-app security log) · App functionality; Fraud prevention, security, and compliance · Not shared |
| App info and performance (from 1.5.3) | Google's in-app updates library sends device metadata, the app version and the list of installed modules to Google Play to find updates; Google says it's encrypted and not shared ([In-app updates → Data safety](https://developer.android.com/guide/playcore/in-app-updates)). `play-services-base`, which it pulls in, collects nothing. Google leaves the answer to you; the cautious one is Collected → "Other app performance data" · App functionality · Not shared |
| App info and performance → "Crash logs" (from 1.5.5) | Collected (Firebase Crashlytics: the stack trace, app state, masked error message and recent screen names when the app crashes or reports an error) · Analytics (Play's purpose for diagnosing and fixing crashes) · Not shared (Google processes it for us) · Optional: from 1.15.2 only from devices where someone turned it on (Account → Account and security → Crash reports); on until turned off before |
| App info and performance → "Diagnostics" (from 1.5.5) | Collected (device details at the time of a crash, such as model, Android version, free memory and storage) · Analytics · Not shared · Optional |
| Device or other IDs (from 1.5.5) | Collected (the Crashlytics installation ID, which counts how many installs a crash affects; no user ID is set) · Analytics · Not shared · Optional |
| Account creation | **Username and password**, and from 1.5.9 **OAuth** (Sign in with Google). From 1.8.0, optional two-factor sign-in with an authenticator app (its key is kept by Firebase Authentication, not in the app's database; no phone number); the fingerprint unlock is on the device, not a way to sign in |
| Personal info | **Email address**, and **Name**: from 1.5.9 for Google sign-ins, from 1.8.0 for anyone who types one (above). No phone number is asked for, and statement files are processed on the device, so Files and docs isn't collected either |
| Data encrypted in transit? | **Yes** (Firebase TLS) |
| Can users request deletion? | **Yes** — in the app (Self → Account and security → Delete account and all data from 1.5.6), or by email to akshatbvora@gmail.com; URL in section 4 |
| Data processed ephemerally? | No |
| Ads / advertising ID | **None** |

From 1.5.6 the app can show phone notifications (bill reminders, budget and daily-limit alerts), switched on in Self → Alerts and limits. They are made on the device from data the app already holds, so nothing new is collected and these answers don't change. The manifest gains `POST_NOTIFICATIONS` (asked for on Android 13+ when switched on), `RECEIVE_BOOT_COMPLETED` and `WAKE_LOCK` (reminders survive a restart) and `VIBRATE` (taps); `SCHEDULE_EXACT_ALARM`, which the notifications plugin declares, is removed, so there is no exact-alarm declaration to make.

## 5b. Payments from your apps (from 1.6.0)

- **Notification access** (`BIND_NOTIFICATION_LISTENER_SERVICE`, granted by the person in Android's settings) has no Play declaration form. The in-app disclosure (Self → Your data → Payments from your apps, shown before Android's access screen) says what is read and why, as the User Data policy asks; the privacy policy has a section on it (wall-ette.com/privacy#payments-from-apps).
- **Data safety:** notification text is processed on the device and never leaves it, so it isn't "collected". Payments it adds go to the wallet like typed entries: Financial info → Other financial info, already declared (row above). No answers change otherwise.
- **SMS:** not read, by any route. The reader skips every app not on its list, messaging apps included (Play forbids deriving SMS data by other means). Share to Wall-ette only takes text the person shares.
- **Sideloading:** in India, Play Protect blocks apps that ask for notification access when installed from a browser, messaging app or file manager; Play installs (and adb, for testing) are unaffected.
- **Release notes / listing:** say it's optional and off until turned on.

## 5c. Paid plans: Essential and Plus (built in 1.6.0, switched off)

1.6.0 carries Google Play billing (`@capgo/native-purchases`, which adds `com.android.vending.BILLING`), the plan screens and the server, all dormant while `config/app.plansLive` is false: everything stays open and no plan screen shows. A tester listed with `node scripts/plans-admin.mjs tester <email>` sees plans before everyone else. Steps, in order (Play Console and Firebase steps are the account owner's):

**When (agreed 28 Nov 2026, changed 6 Dec 2026):** on 28 Nov the payments profile waited for production access, because its verification asked for the app's Play Store link. Google's India page now says the BillDesk verification (RBI's PA-CB rules) is what selling to users *outside* India needs, and a new merchant must finish it before selling there; another version of the page says new merchant accounts selling in India must verify with BillDesk to process transactions, and payouts can be held until it's done. Creating the payments profile itself asks for a business website and a product category, not a store link. So: **create the payments profile now** (business website `https://wall-ette.com`), start BillDesk's verification as soon as Play Console shows its banner (Settings → Payments profile → Start verification; BillDesk emails from onboarding@billdesk.com; documents, a video call and a location check; a GSTIN only if GST law requires one), and set up the subscriptions and test purchases on the closed track meanwhile, so `plansLive` can go on with the production release. Order: payments profile → subscriptions → service account → real-time notifications → licence testers and `plans-admin tester` → test purchases on the closed track → `plansLive` on with the release that announces paid plans. The App Store's side is in docs/IOS.md, "App Store subscriptions".

**Data safety (when the subscriptions are created, before anyone can buy):**

| Question | Answer |
|---|---|
| Financial info → "Purchase history" | Collected · App functionality · Not shared. Which plan and period, its dates and state, and Google Play's purchase token, read from Google Play by the server. Payment details stay with Google Play |
| Personal info → "Email address" | Already declared. Also used for student checks by institution email (App functionality): the address is in the email we send, deleted within two days; after that only a hash is kept |
| Personal info → "Other info" | Collected, **optional** · App functionality · Not shared: institution, course and course end date, only from people who ask for a student review |

**Play Console (after the payments profile, and after a build with the BILLING permission is uploaded to a track):**

1. Monetize with Play → Products → **Subscriptions** → Create subscription, twice. Product IDs can never be reused, so type them exactly:
   - `essential`, name "Wall·ette Essential", with base plans `essential-monthly` (auto-renewing, 1 month, **₹69**; its first year's ₹49 is an offer, step 2) and `essential-yearly` (auto-renewing, 1 year, ₹699).
   - `plus`, name "Wall·ette Plus", with base plans `plus-monthly` (₹79) and `plus-yearly` (₹899).
   - Prices are what people pay, as on wall-ette.com (the owner's prices of 21 Dec 2026: "Plan Free, Essential and Plus"). Play Console rounds rupee prices to ₹10, so set the four prices exactly through the Play Developer API (monetization.subscriptions.patch, regional config for IN), then check the buyer price Play shows for India matches before activating.
   - **Essential by the month is ₹49 for a member's first 12 paid months, then ₹69** (the owner, 25 Dec 2026), and it has to be sold that way from the first sale. Google Play lets an app raise the price of a running subscription in India only for members who accept the rise, and cancels the plan of those who don't; two steps agreed to when buying need no second yes. `essential-monthly` was made at ₹49 on 21 Dec 2026: move it to ₹69 before anyone buys (nobody but testers has).
   - Free needs no product: it's every member without a paid plan.
2. Offers. The free month is for new members only (a restart pays from day one): eligibility **New customer acquisition → Never had any subscription**.
   - On `essential-yearly`, `plus-monthly` and `plus-yearly`: `free-month`, one phase, **Free trial, 30 days**.
   - On `essential-monthly`, two offers, both active (the app reads ₹49 and its 12 months from the second, because Play's plugin gives only the first phase of the first):
     - `free-month-first-year`, for new members as above, two phases: **Free trial, 30 days**, then **Discounted recurring payment, ₹49, 12 billing periods**.
     - `first-year`, eligibility **Developer determined**, one phase: **Discounted recurring payment, ₹49, 12 billing periods**. The app offers it to people who have had a plan before, and to a member moving down from Plus.
   - Switch off the `free-month` made on `essential-monthly` before: with it alone, a new member would be sold a free month and then ₹69, and the app would say so.
   - Set the ₹49 through the API too, exactly. Then check it with a licence tester: Google Play's own sheet must say free for 30 days, ₹49 a month for 12 months, then ₹69.
   - **When paid plans' first year ends:** switch both off on `essential-monthly` and make `free-month` active there again, so people who start later pay ₹69 (members keep the steps they bought), and ship `PRICES.essential.monthly` = 69 in the app, the server's copy and the website.
   Activate the base plans and the offers.
3. Keep Play's **grace period** and **account hold** on (the defaults). The app tells members when Google Play couldn't take a payment.
4. Settings → **License testing**: add the testers' Google accounts. Their purchases are free and renew in minutes; the server marks them as tests.
5. Users and permissions → invite the Cloud Functions service account (`881370415293-compute@developer.gserviceaccount.com`, wall-e-7a113's default compute account) with access to Wall-ette: *View app information*, *View financial data, orders and cancellation survey responses* and *Manage orders and subscriptions*. Without it the server can't read or acknowledge purchases, and Google Play refunds purchases that aren't acknowledged within 3 days.
6. Monetize with Play → Monetization setup → **Real-time developer notifications**: topic `projects/wall-e-7a113/topics/play-billing`, content *Subscriptions and voided purchases*, then **Send test notification**.

**Firebase / Google Cloud (wall-e-7a113, the owner's go each):**

1. The Blaze plan, which Cloud Functions and the scheduler need: **on already**.
2. The Google Play Android Developer API, Cloud Pub/Sub and Cloud Scheduler: **enabled 28 Nov 2026**, with the APIs `firebase deploy` turned on.
3. Pub/Sub topic `play-billing`: **created 28 Nov 2026**, with the **Pub/Sub Publisher** role on it for `google-play-developer-notifications@system.gserviceaccount.com`, so Google Play can send to it.
4. `firebase deploy --only functions,firestore:rules,firestore:indexes` (functions in us-central1, next to the database in nam5): **deployed 28 Nov 2026** from commit 103fd2c, 11 functions and the 1.6.0 rules and indexes. The first deploy of 2nd gen functions on a project fails while Google sets up its service agents: retry after a few minutes. If a callable function then answers 403 to a request without sign-in, its Cloud Run service lacks the public invoker that `firebase deploy` adds on create: `gcloud run services add-iam-policy-binding <name> --region us-central1 --member=allUsers --role=roles/run.invoker` (the functions check sign-in themselves; a working one answers 401).
   Old container images are deleted after 1 day (`firebase functions:artifacts:setpolicy --location us-central1 --days 1`, **set 28 Nov 2026**); running functions don't need them.
   From 1.15.2 the functions are in asia-south1, beside the database `mumbai` (§5m), so both commands above name `asia-south1`.
5. Only for student checks by email: install the **Trigger Email from Firestore** extension on the `mail` collection with an email service, name that service in the privacy policy, then set `config/students` → `emailChecks: true` and `domains` (for example `["ac.in", "edu.in", "edu"]`).

**Try it, then switch on:**

- Testers: `node scripts/plans-admin.mjs tester <email>`, then sign out and in. Buy, move up, move to yearly, cancel and restore on the closed-test build; Self → Your plan shows the state.
- Production: Firebase console → Firestore → database `mumbai` → `config/app`, three fields (from 1.15.2, `services/noticeRules.ts`). Each day is a **string** like `2027-01-15`; anything else, or no field, shows nothing:
  0. **Before the first of them:** `node scripts/plans-admin.mjs tester <email> --review` for the account Google's and Apple's reviewers sign in with (App access). It never gets the free Plus below, so a reviewer can buy a plan.
  1. **Before the launch** (30 days is the proposal, if the lawyer agrees; never later than the day before): `plansStartOn` = the day paid plans start. Every member gets the notice once, with their three months of Plus, what stays free, what changes, the prices and a way to take a copy of their records; the bell and Account → Membership keep it. The nightly job (`referralRewards`, 06:30 IST) then gives everyone who joined before that day **Plus at ₹0 for three months from it** (the owner, 25 Dec 2026): no payment details, no renewal, and it shows only once `plansLive` is on. It goes on for a week after the day, so nobody who joined the evening before is missed. If the day moves, change the field: the next night works it all out again. The functions with this in them must be deployed first; the log says "Plus given to people who joined before paid plans", with how many.
  2. **On the launch day**, once the website with the new Terms is live: `termsVersion` = the day on the new Terms and Privacy Policy. Members accept them on their next start (a parent or guardian for a child's account); until then adding an entry, importing and choosing a plan wait, while reading, exporting and deleting stay open. Never set it before the website shows that version.
  3. Then boolean `plansLive` = true, after 06:30 IST that morning, so people who joined the day before have their Plus already.

## 5d. Hub: splitting with friends (from 1.7.0)

Hub keeps shared groups in Firestore (`hubGroups`), readable only by the accounts that joined each one; invite links are made and checked by Cloud Functions (`hubInvite`, `hubInvitePeek`, `hubJoin`, `hubRevokeInvite`; `forgetHub` on account deletion). docs/PLAN_1.7.0_HUB.md has the design.

**Data safety (update with the 1.7.0 release):**

| Question | Answer |
|---|---|
| Personal info → "Name" | Already declared (optional, App functionality, not shared). Also the names people type in Hub for themselves and for friends they add. |
| Financial info → "Other financial info" | Already declared. Also Hub's expenses and payments: what for, amount, day, who paid, how it's split, category, note. |
| Financial info → "User payment info" | Collected, **optional** · App functionality · Not shared: a member's own UPI ID, added to be paid back by UPI. (The cautious category: a UPI ID can carry a phone number.) |
| Shared? | Still **no**. Group members see a group's data because a member put them in it and they joined: a transfer the user starts and expects, which Play doesn't count as sharing. |
| Contacts | **Not collected.** No contacts permission or picker: friends are added by name, and invite links are sent by the person from their own phone. |
| Deletion | Unchanged URL. Deleting the account deletes the groups only that account was in; in shared groups it leaves just the name, marked as left (privacy policy, Hub); from 1.15.2 the name goes too and reads "Former member". |

**Other Play points:** the new intent filter (`wallette://join/<CODE>`) needs no permission or declaration. Hub records splits and repayments only, with no interest or lending (Financial Services policy: personal loans don't apply). The release notes say what's new in plain words (services/releaseNotes.ts 1.7.0).

## 5e. Family and profiles (from 1.9.0)

A family keeps its members' shared months in Firestore (`families/{id}`, `members/`, `months/`), readable only by the accounts in it; links are made and checked by Cloud Functions (`familyInvite`, `familyInvitePeek`, `familyJoin`, `familyRevokeInvite`, `familyLeave`, `familyRemove`; `forgetFamily`, `forgetProfiles` and `forgetProfileInFamily` on deletion). Profiles you manage are wallets inside the account (`users/{uid}/profiles/`). docs/PLAN_1.9.0.md has the design.

**Data safety (review with the 1.9.0 release):**

| Question | Answer |
|---|---|
| Personal info → "Name" | Already declared (optional; App functionality and personalization; not shared). Also the name each member goes by in their family, and the names given to profiles. |
| Financial info → "Other financial info" | Already declared. Also what each member chooses to share with their family: each month's spent, in, sent to family and moved within the household, spending by category and, if they choose, each entry's day, payee, category and amount; and the wallets of profiles you manage (the same kinds of data as your own). |
| Shared? | Still **no**. Family members see what a member chose to share because that member joined and chose it: a transfer the user starts and expects, which Play doesn't count as sharing. |
| Contacts | **Not collected.** No contacts permission or picker: links are sent by the person from their own phone. |
| Children | Accounts stay 18 and over (terms). A parent or guardian may keep a profile for a child inside their own account; the child doesn't use the app, so the Target audience answers (18 and over) don't change. **From the under-18 terms (approved by a lawyer on 3 Dec 2026):** a child can have an account only from a parent's or guardian's hand-over, with their consent. The app is still designed for adults, so the Target audience answers stay 18 and over. |
| Deletion | Unchanged URL. Deleting the account deletes its profiles and takes it, its profiles and what they shared out of its family; the last one out deletes the family (privacy policy, Family). |

**Other Play points:** the verified App Links filter gains `/app/family/` (same domain, already verified in 1.8.0); no new permission. Release notes: services/releaseNotes.ts 1.9.0.

## 5f. 1.10.0: your own bank, household budgets, Split and Account, required updates, payments while closed

versionCode 23, versionName 1.10.0. What changes for Play:

| Question | Answer |
|---|---|
| Data safety | **Nothing new to declare.** Bank set-ups (`users/{uid}/bankProfiles`) keep only a statement's layout: its column headings with numbers taken out, which column is which and how dates and amounts are written; no rows, amounts or names (app configuration, like settings). Household budgets (category and amount, on the family document) fall under Financial info → "Other financial info", already declared; family members see them because they joined the family, which Play doesn't count as sharing (5e). Payments added while the app is closed come from the same notification text as before, processed on the phone and deleted; the payments are financial info, already declared. The update check asks Google Play only. Still no SMS. |
| Deletion | Unchanged URL. In the app the path is now Account → Account and security → Delete account and all data (the tab was Self); it also deletes bank set-ups. |
| Permissions | None new in the merged manifest: `POST_NOTIFICATIONS` and `RECEIVE_BOOT_COMPLETED` were already there through @capacitor/local-notifications; the app now declares them itself too. Two JobScheduler services (`UpdateCheckJob`, `CaptureJob`) and a receiver, none exported. No foreground service. CSV files come through the same file picker. |
| Required updates | From 1.10.0 every update Play offers is required (Google's full-screen update). Builds 1.5.3–1.9.0 only block below `config/app.androidMinVersionCode`, so **once 1.10.0 is out to everyone**: Firebase console → Firestore → `config` → `app` → `androidMinVersionCode` = 23 (a number). Leave it there; 1.10.0 and later don't read it. Builds before 1.5.3 can't be made to update. |

Release notes: services/releaseNotes.ts 1.10.0 (496 of 500 characters). Listing, if the owner wants it (Store presence → Main store listing): in the import paragraph, after the bank list, "Another bank's Excel or CSV statement can be set up once, and its next statements read by themselves." The 1.9.0 phone screenshots show the old names (Self, Hub) in the tab bar and Home's switch; new ones can be taken from the harness when wanted.

## 5g. 1.11: your own bank from PDFs

1.11.0 (versionCode 24) went to closed testing on 1 Dec 2026 and was replaced the same day by 1.11.1 (versionCode 25), which takes out "Add your bank's app" (adding a bank app not on the list, from its notifications) and allows screenshots again while testing. What changes for Play with 1.11.1:

| Question | Answer |
|---|---|
| Data safety | **Nothing new to declare.** A PDF set-up is saved like an Excel or CSV one (5f): the statement's layout only, no rows, amounts or names. |
| Permissions | None new in the merged manifest. |
| Payments from your apps | As in 1.10.0: only the listed apps; the disclosure and the privacy policy are back to 1.10.0's wording on what is read. |
| Screen capture | Allowed in this build, for testers (section 8 turns it off for Production). |

Release notes: services/releaseNotes.ts 1.11.1 (one line). Listing, if the owner wants it (Store presence → Main store listing): in the import paragraph, "Another bank's PDF, Excel or CSV statement can be set up once, and its next statements read by themselves."

## 5h. 1.13.0: Shared, profile types and books, money terms

versionCode 27, versionName 1.13.0. Shared keeps each share and the copy the
owner's device writes in Firestore (`shares/{id}`, `data/`, `questions/`;
`users/{uid}/shareLog`, `shareKeys`), made and ended by Cloud Functions
(`shareCreate`, `shareChange`, `shareRelink`, `shareInvitePeek`,
`shareAccept`, `shareStop`, `tidyShares`, `forgetShares`). Profiles have a
type and details; a business can keep invoices
(`users/{uid}/profiles/{pid}/invoices`); a family member's profile can be
handed over to their own account (`handovers/{code}`; `handoverCreate`,
`handoverCancel`, `handoverPeek`, `handoverAccept`). What changes for Play:

| Question | Answer |
|---|---|
| Messages → "Other in-app messages" | **New: Collected**, optional · App functionality · Not shared. A person a share is opened by can ask about an entry, and the owner answers; the question and answer are kept with the share (deleted when it ends) and only the two of them see them. |
| Personal info → "Name" | Already declared. Also the name a person goes by in what they share, who a share is for ("My CA"), a profile's relation, an HUF's karta and a business's clients on its invoices. |
| Financial info → "Other financial info" | Already declared. Also what a person chooses to share (balances, each month's summary, entries), a business's details (what it does, how it's set up, its GSTIN), its invoices (client, number, dates, amounts, GST and TDS, paid or not) and a family member's allowance. Books, presumptive income and the tax pack are worked out on the device. |
| Shared? | Still **no**. A share is started by the owner and opened by the one person they sent the link to; a hand-over moves a wallet to the account the manager gave the link to. Both are transfers the user starts and expects, which Play doesn't count as sharing. |
| Deletion | Unchanged URL. Deleting the account also ends its shares (the copies and questions go), deletes its sharing record and hand-over links, and takes it out of shares it was shown (privacy policy, Shared). |
| Permissions | None new. The App Links filter gains `/app/shared/` and `/app/handover/` (the domain is already verified), and Open with and Share take PDF, Excel and CSV files (intent filters, no permission). |
| Financial features | Record-keeping only: books, presumptive income figures and a tax pack worked out from the person's own entries, said to be not tax advice. No payments, lending or filing. |

Release notes: services/releaseNotes.ts 1.13.0 (Android's 479 of 500
characters). The iPhone's longer notes go in TestFlight's What to Test, and
later in the App Store's What's New.

## 5i. 1.14.0: the 3 December review (Splitz, Review, under-18s)

versionCode 28, versionName 1.14.0 (docs/PLAN_REVIEW_3DEC.md). Splitz keeps
each group's monthly costs (`hubGroups/{g}/repeats`) and reminders to settle
up (`hubGroups/{g}/nudges`), and an itemised bill keeps its lines on the
expense. Sign-up records that the person confirmed they're 18 or over
(`users/{uid}.ageConfirmed`); taking a wallet handed over records it too, and
a child's hand-over link records the parent's consent (off until the
under-18 terms are live). What changes for Play:

| Question | Answer |
|---|---|
| Messages → "Other in-app messages" | Already declared (1.13.0). Also Splitz reminders: who reminded whom in a group, the amount and when, shown to that person in Splitz and the bell; deleted once they've settled up. |
| Financial info → "Other financial info" | Already declared. Also a group's monthly costs (what, how much, which day, who pays, how it's split) and an itemised bill's lines (each item, its price and who had it). |
| Personal info → "Other info" | **New: Collected**, required · Account management; Fraud prevention, security, and compliance · Not shared. That the person confirmed they're 18 or over when signing up or taking a wallet; once the under-18 terms are live, that a child's account was opened with their parent's or guardian's consent, and whose. No date of birth or ID. |
| Shared? | Still **no**. |
| Deletion | Unchanged. Deleting a group deletes its monthly costs and reminders; a taken child's hand-over link (the consent record) goes with the child's account. |
| Permissions | None new. |

Release notes: services/releaseNotes.ts 1.14.0 (Android's lines, under 500
characters). The iPhone's longer notes go in TestFlight's What to Test, and
later in the App Store's What's New.

## 5j. 1.14.1: the under-18 terms

versionCode 29, versionName 1.14.1. The terms and privacy policy allow a
child's account opened from a parent's or guardian's hand-over (approved by
a lawyer on 3 Dec 2026), and `config/app.childAccounts` is turned on once
the website shows them. The app's only change is the terms date it records
at sign-up. **Data safety: no change**: §5i's "Other info" already covers the
parent's consent. Target audience stays 18 and over (the Children row in
§5e). Release notes: services/releaseNotes.ts 1.14.1.

## 5k. 1.15.0: the ledger and Vault's reports

versionCode 30, versionName 1.15.0 (set 5 Dec 2026). Every
entry is booked in one set of books, and Vault shows Entries, Cash flow,
Budget, Net worth and Review. Import reads card statements, lenders'
statements and interest certificates, a CAS and the AIS (on the device; only
the numbers are kept). What the person decides is kept per wallet in
`settings/ledger`. What changes for Play:

| Question | Answer |
|---|---|
| Financial info → "Other financial info" | Already declared. Also what the books keep: answers in Review, cash counts, the values of things owned and owed, loans' and deposits' terms, a loan's balance and EMI splits and a certificate's year, a CAS's holdings (each fund's or security's name, ISIN, units, price and value), the year's TDS by kind (typed, or read from the AIS) and the budget plan; a card statement's rows are entries. Files are read on the device and not kept, and no PAN, folio, demat or client number is read (the privacy policy's "Statements are processed on your device", from 1.15.0). |
| Shared copies | A share of every account also carries each month's statements (net worth; from Summary up, cash flow and budget) and, at Every entry, the year's tax pack; a family member's month carries their cash flow and budget lines, and their net worth only if they turn it on. Still **not sharing** in Play's sense: the person starts it and expects it (5e, 5h). |
| Price lookups | **New request, no new answer.** The Android and iPhone apps download AMFI's file of every fund's NAV (nothing about the person goes with it) and ask `mf.captnemo.in` for a fund's past NAVs by its ISIN, about once a month; the web asks it once a day for each fund. (1.15.0 and 1.15.1 downloaded BSE's daily file of closing prices too; 1.15.2 doesn't.) Only the fund's public ISIN is sent, with no account, name or user ID, so it's anonymous data, which Play doesn't count as sharing. The privacy policy names it (Services we use; Requests to other services). The cautious alternative is to mark "Other financial info" as Shared, for App functionality; that would show "Shares data" on the listing. |
| Shared? | Still **no**, with the price lookups as above. |
| Deletion | Unchanged URL. In the app the path is now **Account → Delete account** (the Danger zone at the end of Account; it was under Account and security). Update the path wherever the reviewer notes give it (Play: App access; App Store Connect: App Review notes). Deleting the account deletes `settings/ledger` with the rest. |
| Permissions | None new: no change to the manifest. The price file comes over the internet like the rest. |
| Financial features | Unchanged: record-keeping. Prices and the tax pack are shown for the person's own records; no advice, trading, payments or lending. |

Release notes: services/releaseNotes.ts's 1.15.0 entry
(`node scripts/check-app-updates.mjs` prints each app's lines; Android's are
489 of Play's 500 characters). The iPhone's go in TestFlight's What to Test,
and later in the App Store's What's New.

Deploy before the apps go out (the owner's go each, 2 Dec rule):
`npx firebase-tools deploy --only firestore:rules,functions --project
wall-e-7a113`. The rules take shares' `s_YYYY-MM` and `tx_YYYY` documents and
a family month's `st` and a member's `worth`; the functions copy
`settings/ledger` and a wallet's own categories on a hand-over and keep
`worth` when a member's key changes. 1.14 apps keep working with both.
Then `npm run deploy` (the web app and the privacy policy, dated 4 December
2026: price lookups, and the new paths).

## 5l. 1.15.1: App Store billing, and Free

versionCode 31, versionName 1.15.1 (set 21 Dec 2026). Vault's Personal,
Family and Shared move into Cash flow, Budget and Net worth; Pulse looks at
your own money; a tap on who's signed in opens Whose wallet; the account
menu has the Danger zone. Paid plans stay off for everyone but plan testers
(`config/app.plansLive`): the iPhone app buys through the App Store, and with
plans on, a member without one is on Free (§5c; the owner's decisions of 21
Dec). What changes for Play:

| Question | Answer |
|---|---|
| Data safety | Unchanged in this release. With the release that turns plans on: Financial info → Purchase history (collected, App functionality, not shared). |
| Deletion | Unchanged URL. Account → Delete account still works, and the account menu's Danger zone now leads there too. |
| Permissions | None new: no change to the manifest. |
| Financial features | Unchanged: record-keeping. |

Release notes: services/releaseNotes.ts's 1.15.1 entry, the same lines for
all three apps (`node scripts/check-app-updates.mjs`; 427 of Play's 500
characters). The iPhone's go in TestFlight's What to Test, and later in the
App Store's What's New.

The rules and functions are already deployed, from `4997716` (21 Dec, 18:26
IST). Then `npm run deploy`: the web app, and the site's privacy policy and
terms dated 6 December 2026 (App Store billing) and its pricing with Free and
the new prices.

## 5m. 1.15.2: fixes from the 24 December review, and the launch build

versionCode 32, versionName 1.15.2 (set 24 Dec 2026). **The version to launch
with on Google Play and the App Store** (the owner, 24 Dec). **The database and
the server move to Mumbai** (the owner, 24 Dec; docs/TECH_SPEC.md §3). The rest
is fixes. In all three apps: a new Splitz group updates at once, Vault's icons
and tabs, net worth's headline and Left to spend's label, and one failure no
longer blanks the app. Then what the questions for the lawyer led to (25 Dec):
the plans open on monthly, with a year's cost and the first charge's day, and
Plus moves down to Essential at any time; a notice before paid plans start and
then new terms to accept (§5c, Production); crash reports are off until someone
turns them on; a child's account can't buy a plan, or show its entries to
anyone but the family its parent or guardian is in; a deleted account becomes
"Former member" in Splitz; fonts come with the app; and Account → About has the
open-source notices. On the web: whose computer it is, the lock after 15
minutes, and the sign-in page on a phone's browser. In the Android app,
screenshots are blocked again, as the privacy policy says. Paid plans start on
the day of the public launch, not with this build. What changes for Play:

| Question | Answer |
|---|---|
| Data safety | The same answers. Where the data is kept changed (Play doesn't ask), and what the web app keeps in a browser. Crash logs and Diagnostics stay Collected and Optional: from this version only where someone turned them on. |
| Deletion | Unchanged URL and steps. |
| Permissions | None new: under `android/`, only the version, `BLOCK_SCREEN_CAPTURE` and crash reports' default (off) changed. |
| Financial features | Unchanged: record-keeping. |

Release notes: services/releaseNotes.ts's 1.15.2 entry (`node
scripts/check-app-updates.mjs`): five lines for every app, one more for the
phones (crash reports), one for Android (screenshots; 479 of Play's 500
characters) and four more for the web, where they open from the bell.

**Not to be released before the wallets are in Mumbai.** The database, its
rules and the functions go there first, then the copy, then the web app and
the stores, in the order of the project's plan ("Plan move to Mumbai"). A phone
that updates too early says its wallet is on its way; the web app can't tell,
and would start afresh. `npm run deploy` also puts the policies dated 25
December 2026 live (privacy, terms and cookies): the lawyer sees the changed
paragraphs before it.

## 5a. Sign in with Google (from 1.5.9) — set up before building the 1.5.9 bundle

The app signs in with Google through Android's own account picker (Credential Manager), then Firebase (`services/googleSignIn.ts`); the web app and website use Firebase's Google popup. Nothing here is a secret.

- [x] Firebase console → Authentication → Sign-in method → **Google** is on; support email akshatbvora@gmail.com. Its "Web client ID" reads `881370415293-3n8j6fo1j38ch0mq1m2588osgpp2ddub.apps.googleusercontent.com` (`GOOGLE_WEB_CLIENT_ID` in `services/googleSignIn.ts`). Checked 27 Nov 2026.
- [x] Firebase console → Project settings → Your apps → Android `com.wallette.app` → SHA certificate fingerprints: SHA-1 and SHA-256 for each key that signs a copy people install (added 27 Nov 2026; Firebase made an Android OAuth client for each SHA-1):
  - the **Play app signing key** (Play Console → Test and release → App integrity → App signing): every copy installed from Google Play. Its key is "Quantum-ready", so there are three: the classical key and the post-quantum key now in use, and the previous key;
  - the **upload key**: a bundle you install yourself;
  - the PC's **debug key**: builds from Android Studio, such as the emulator's.
  Without the right one, Google's picker says Wall·ette isn't set up (`[28444] Developer console is not set up correctly`). A new fingerprint can take a while to work, sometimes hours. If Play's app signing key changes again, add the new key's fingerprints here too.
- [x] Authentication → Settings → **Authorized domains**: `wall-ette.com` and `www.wall-ette.com` are there (with `localhost` and the two Firebase domains), so the popup works on the website and the web app. "Link accounts that use the same email" is on (the default).
- [x] Google Cloud console (project wall-e-7a113) → Google Auth Platform → **Branding**: app name "Wall·ette" (it read "project-881370415293", Google's placeholder, which Google shows to everyone who signs in: "to continue to …"; Firebase's Google provider calls the same name "Public-facing name for project"), with the links wall-ette.com, wall-ette.com/privacy and wall-ette.com/terms and the authorized domain `wall-ette.com`. Changed by the owner, 27 Nov 2026. Support email is set. Leave the logo empty: adding one starts a Google review. **Audience**: External, **In production** (in Testing only listed test users could sign in). With only the email and profile scopes no Google review is needed.
- [x] Google Cloud console (project wall-e-7a113) → Google Auth Platform → **Clients** → the web client `881370415293-3n8j6fo1j38c…` ("Web client (auto created by Google Service)"):
  - **Authorized redirect URIs**: `https://wall-ette.com/__/auth/handler`, beside `https://wall-e-7a113.firebaseapp.com/__/auth/handler` (keep both).
  - **Authorized JavaScript origins**: `https://wall-ette.com`, beside the firebaseapp.com origin. An origin is the domain alone; a path there is refused ("Invalid Origin: URIs must not contain a path"), and the page won't save.

  Saved by the owner on 30 Nov 2026. Google accepted the redirect at 10:29 UTC that day; Firebase's own sign-in start for wall-ette.com reached Google's sign-in page.

  Since the 1.9.0 web build, the web app and website sign in with `authDomain: "wall-ette.com"` (services/firebase.ts, site/src/lib/firebase.ts), so Google's popup runs on wall-ette.com instead of wall-e-7a113.firebaseapp.com. Without the redirect, Google sign-in on the web fails with `redirect_uri_mismatch`. Email and password sign-in is unaffected, and so is the Android app, which doesn't use the popup.
- [x] Play Console → **Data safety**: "OAuth" under account creation, and Name (collected, not shared, not ephemeral, optional; App functionality and Account management, like Email address). Saved 27 Nov 2026 and checked; Managed publishing is off, so it goes for review when submitted from Publishing overview.
- Accounts: a Google sign-in with the same Gmail address as an existing email-and-password account opens that same wallet. If that email address was never verified, Firebase replaces the password with Google for it (Google is trusted for Gmail addresses), so from then on it unlocks with Google: the lock screen, Change password and Delete account follow whichever ways in the account has.

## 6. Store listing — ready to paste

**App name:** Wall-ette · **Package name:** `com.wallette.app` (permanent; it must match the AAB)
**Category:** Finance · **Tags:** personal finance, expense tracker
**Contact email:** akshatbvora@gmail.com (shown publicly on Google Play) · **Website:** https://wall-ette.com

**Short description (≤80 chars):**
> Mindful expense tracker: import bank statements, get insights, stay on budget.

For 1.5.9 (the brand kit), replace it with:
> Your personal finance companion: import bank statements, see where money goes.

**Full description:**
> Wall-ette is a calm, private way to understand your money.
>
> 🌿 MINDFUL BY DESIGN — A zen, clutter-free interface that makes checking your finances a pleasant ritual instead of a chore.
>
> 📄 IMPORT YOUR BANK STATEMENTS — Drop in a PDF or Excel statement from IDFC FIRST, HDFC, SBI, Kotak, Union Bank or Saraswat Bank, and Wall-ette reads every transaction on your device and checks it against the running balance — the file never leaves your phone. Other banks' PDFs often work too. Automatic categorization tuned for Indian merchants and UPI, with duplicate detection built in.
>
> 📊 INSIGHTS THAT MEAN SOMETHING — A live Pulse of your spending: month-over-month category shifts, a daily spending heatmap, weekday patterns, budget pace projection, and automatic detection of recurring charges and subscriptions.
>
> 💼 KNOW YOUR INCOME — Income stream classification (fixed / recurring / one-off), an income stability score, next-pay countdown, and a money-flow diagram from sources to spending to savings.
>
> 💸 KNOW WHAT'S LEFT — Left to spend shows what you can still spend before your next pay, once bills still to come and your savings goal are set aside. Optional reminders the evening before a bill is due.
>
> 🔐 PRIVATE & SECURE — Email + password sign-in, automatic session lock, per-user encrypted cloud sync via Google Firebase, full offline support. All insights are computed locally — no AI services, no ads, no data selling. Export or back up everything, anytime.
>
> 💱 ANY CURRENCY, LIVE RATES — Show amounts in any currency, converted at live exchange rates. Everything stays saved in rupees, to the paisa.
>
> Wall-ette — your mindful money companion.

For 1.5.9, three changes to paste: the first paragraph becomes "🌿 CALM BY DESIGN — Wall·ette's sage look, a choice of colour themes and a friendly mascot make checking your money a pleasant ritual instead of a chore."; the bank list in the import paragraph becomes "IDFC FIRST, HDFC, SBI, Kotak, Union Bank, Saraswat Bank or Equitas"; and the last line becomes "Wall·ette — your personal finance companion."

The "KNOW WHAT'S LEFT" paragraph went into the listing with 1.5.6 (24 Nov 2026). The currency line was rewritten on 25 Nov 2026: the old one named only INR, USD, EUR and GBP, but since 1.5.6 any currency can be shown, at live rates. The owner put it into the listing on 25 Nov 2026 (Play Console → Grow users → Store presence → Main store listing → Full description).

**Graphics (in `store-assets/`):**
- [x] App icon 512×512 — `store-assets/icon-512.png` (1.5.9: the brand kit's icon, drawn by `scripts/brand-icons.mjs`). Saved as a 32-bit PNG on 30 Nov 2026 (same pixels, fully opaque), because Play asks for a 32-bit PNG with alpha.
- [x] Feature graphic 1024×500 — `store-assets/feature-graphic-1024x500.png` (1.5.9: the mascot, wordmark and tagline; a 24-bit PNG, as Play asks).
- [x] Phone screenshots for the 1.5.6 look — `store-assets/screenshots-1.5.6/` (8 × 1080×1920: Home, Pulse, Left to spend, Trends, Categories, Import, Vault, Flow). Sample data only, never a real account. The Play build blocks screenshots (audit M11), so they're taken from the web build with made-up data (the 19 Nov set in `store-assets/screenshots/` is the old look).
- [x] Phone screenshots for 1.9.0 — `store-assets/screenshots-1.9.0/` (on the PC, not in git): the same eight screens, 1080×1920, made-up data, taken on 30 Nov 2026 from the web build with the UI harness. The import is shown at its balance check. Two real shop names in the made-up data were swapped for invented ones. They replace the 1.5.6 and 1.5.9 sets.
- [x] Uploaded by the owner on 30 Nov 2026: the icon, the feature graphic and the eight 1.9.0 phone screenshots. They replace the old icon and feature graphic (a round head with square, binocular-style eyes, the image closest to WALL-E) and the 1.5.6 screenshots, whose Home header showed that old head.
- [x] Desktop screenshots for 1.9.0 — `store-assets/screenshots-desktop-1.9.0/` (on the PC, not in git): the same eight screens at 2560×1440 (16:9), the web build's desktop layout with the same made-up data. Play asks for 4–8, PNG or JPEG, up to 8 MB each, 16:9 or 9:16, each side 1,080–7,680 px.
- [ ] Preview video (owner): the 61-second listing cut (1920×1080; its music was generated for it, so nothing for Content ID to claim). Upload it to YouTube as unlisted or public: not made for kids, no age restriction, no monetisation, embedding left on. Paste the full `https://www.youtube.com/watch?v=…` link (no playlist or time parameters) into the listing's Video field.
- [ ] Owner: save the listing and send the changes for review.

## 7. Remaining Play Console forms (~20 min, all simple)

- [ ] Content rating questionnaire → finance app, no objectionable content → rates "Everyone".
- [ ] Target audience: 18+ (finance) or 13+; pick 18+ to keep it simple.
- [ ] App access: provide a **test account** (create a dummy email/password in the app) so reviewers can log in. Note in the access instructions: "Statement import is optional; sample data can be added via New Entry."
- [ ] Ads: **No**. Advertising ID: **No** (the app doesn't use it).
- [ ] Government apps: No. Financial features: Wall-ette is a **personal expense tracker** — it does NOT provide loans, banking, payments, investments or advice. Declare "My app doesn't provide any financial features".
- [ ] Countries: start with India (+ anywhere else you like).

## 8. Testing and release

A new personal account can't release to Production until a closed test has had **at least 12 testers opted in for 14 days in a row**.

- [ ] **Internal testing:** upload the AAB and install it from the test link on your phone. It installs next to the old sideloaded Wall-ette (`com.wallet.walle`), so sign in on it, then uninstall the old one; your data comes back from the cloud. A local build of `com.wallette.app` has a different signature, so uninstall that first.
- [ ] **Closed testing:** add the testers by email list or Google Group and send them the opt-in link. They must stay opted in for 14 days in a row (leaving restarts their count). Keep notes of their feedback.
- [ ] Dashboard → **Apply for production**. It asks about the closed test (recruiting, engagement, feedback), the app (audience, value, expected installs) and readiness (what you changed after testing). Review usually takes up to 7 days.
- [ ] Before the Production release: tidy the test accounts in Firebase console → Authentication. Keep the made-up `@example.com` ones in use (the test app on the phone and the test emulator) and whichever login Play Console → App content → App access gives the reviewers; delete the `@gmail.com` test accounts nobody uses (real mailboxes that may belong to someone else). Deleting is permanent.
- [x] Before the Production release: block screenshots again. Done in 1.15.2 (32), the launch build (the owner, 24 Dec 2026): `BLOCK_SCREEN_CAPTURE = true` in `android/app/src/main/java/com/wallette/app/MainActivity.java`, with a release note. Off from 1.7.0 to 1.15.1, but for a day in 1.11.0, so testers could take screenshots. Debug and test builds always allow them, for store screenshots; `scripts/check-app-updates.mjs` fails if it goes off again.
- [ ] **Production:** create the release and submit it for review (typically 1–7 days).
- [ ] Once Production is live: set `PLAY_LISTING_PUBLIC = true` in `utils/site.ts` and deploy the website, so wall-ette.com shows Android visitors a banner that opens Google Play.

Paid plans go through Google Play's billing: set up a merchant payments profile in Play Console, then follow section 5c.

## 9. Shipping an update

Play installs updates by itself. From 1.5.3 the app also offers them (Google's prompt, then an **Update ready · Restart** banner) and shows **What's new** once after an update (also under Self → About → What's new from 1.5.6).

**Each release goes to Android, iPhone and the web together: follow docs/RELEASE.md** (branches main, beta and stable; one versionCode for all three). Android's part:

1. `versionCode` (+1) and `versionName` in `android/app/build.gradle`, read by the iPhone build and the web code too; the notes at the top of `RELEASE_NOTES` in `services/releaseNotes.ts`; `node scripts/check-app-updates.mjs` checks them against `build.gradle`.
2. Beta: `npm run android:bundle` from `beta`, upload the AAB to Closed testing, and paste the same lines into **Release notes** (500 characters at most).
3. Stable: promote that release to Production with Managed publishing, and publish it when the App Store version is approved, as the web goes live.

**When the app doesn't offer an update** (check in Self → About → Check for updates, from 1.5.7):
- *"This copy wasn't installed from Google Play"*: the phone has a build from Android Studio or an APK. Play can't update it, and a Play copy won't install over it (different signature). Uninstall it, then install Wall-ette from the Play test link; the data comes back from the cloud.
- *"You have the latest version"* while Play Console shows a newer release: the Play Store app hasn't noticed it yet. Open Play Store → profile → Manage apps & device (that refreshes the list), then check again. Right after approval this can take a few hours.
- No prompt at all, but the app is already on the new version: Play updated it in the background first; What's new appears once instead.

**Requiring an update** (a bug that damages data, or a Firestore change old versions can't handle):

- [ ] One time: deploy the rules (`firebase deploy --only firestore:rules`) so signed-in users can read `config/app`. Until then the app treats the minimum as 0.
- When the fixed release is at 100%: Firebase console → Firestore → collection `config`, document `app`, number field `androidMinVersionCode` = that release's versionCode. Set to **18** (1.6.0) on 28 Nov 2026, with the 1.6.0 web app live: entries stored by month need 1.6.0 on Android too. Older builds open Google's full-screen update, and a **Time to update** screen if the user backs out.
- The app only blocks when Google Play offers it an update, so setting the minimum too early locks nobody out; it waits until Play has the release for them. Set it to 0 to switch it off. Builds before 1.5.3 don't read it.

**Testing the update prompt:** it only works for an app installed from Google Play with the Play signing key, never a local build. With internal app sharing (Play Console → Internal app sharing): install build N from its link; upload build N+1 (higher versionCode), open its link but don't install it from the Play page; then open Wall-ette from the home screen and Google's prompt appears. The Google account must have installed the app from Play at least once. Steps: [Test in-app updates](https://developer.android.com/guide/playcore/in-app-updates/test).

## Done already (for the reviewer's benefit)

- Target SDK 36 ✓ (Play's requirement since 31 Aug 2026)
- No simulated security features (demo MFA/biometric removed in v1.1.0)
- Privacy policy live and accurate ✓ · Account deletion erases cloud data and the copy on the device ✓ · No ads SDK ✓ · Data safety answers match actual behavior ✓
