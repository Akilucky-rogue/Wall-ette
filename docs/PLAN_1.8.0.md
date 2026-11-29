# 1.8.0 and 1.9.0 plan: onboarding, accounts and Cash, two-factor, family

Asked on 29 November 2026, with these answers: family mode is **both**
members who sign in and profiles you manage; onboarding is a **guided
set-up**; multiple accounts get **all four** improvements; and authenticator
two-factor may be **switched on** in Firebase.

Proposed split, to keep each release testable:

- **1.8.0:** two-factor sign-in, accounts and Cash, money sent to family in
  Pulse, onboarding, invite links that open the app.
- **1.9.0:** family mode, members who sign in first, then profiles you
  manage. Onboarding's "Family and friends" step offers Hub until then.

While paid plans are off (`config/app.plansLive` false) everything here is
open to everyone. How family mode fits the plans (Plus, or a family plan) is
decided with the prices, before plans go live.

## Two-factor sign-in

Built in 1.5.x (`services/mfa.ts`, Self's sheet, Auth's code step) and
parked behind "Coming soon" until Firebase allows TOTP.

- **Firebase:** turn on the TOTP provider in the project's Identity Platform
  config (`mfa.providerConfigs[].totpProviderConfig`, `adjacentIntervals` 5),
  approved 29 Nov. It only lets people enrol; nobody is asked for a code
  until they do. Switching it off again is safe only while nobody has
  enrolled.
- **Self → Account and security:** the row shows On or Off and opens the
  sheet: scan or type the key, enter a code, done.
- **Before enrolling:** Firebase needs a verified email. Accounts with an
  unverified one (email and password) get "Verify your email" first: send
  the link, then Continue checks again. A sign-in older than a few minutes
  asks for the password (or Google) again, in the sheet.
- **Recovery:** Firebase TOTP has no backup codes. The sheet says so, and
  suggests adding the key to a second device. Support can remove two-factor
  for an account after checking it's theirs
  (`scripts/mfa-admin.mjs off <email>`, Admin SDK).
- **Sign-in:** email and password, and Google (web popup and Android's
  picker), all reach the code step through `auth/multi-factor-auth-required`.
- Release notes, privacy policy (the key lives with Google's sign-in
  service), Data safety unchanged (no new data collected by Wall-ette).

## Accounts and Cash

Today an account appears only when a statement shows its number
(`services/accounts.ts`: bank and last four digits, with its opening
balance); typed entries have none ("Other entries"); balances show under
Self → Your data → Bank accounts.

- **Add and name accounts.** Add a bank account by hand: bank (the banks
  Wall-ette reads, or any name), its last four digits, an optional nickname
  ("Salary"), and what it holds today. The last four digits are required,
  because a statement's account is matched by them; an account added by
  hand and a statement of it are one account. Nicknames and archiving
  (hidden from pickers, entries and balance kept) on the Accounts page.
- **Cash** is an account of its own (key `cash`): "Cash in hand" today, when
  you add it. With Cash on, an ATM withdrawal (category Cash Withdrawal)
  moves money from the bank to Cash: money moved, not spending. Cash you
  spend is an entry in Cash. **Count your cash** on the Cash account: type
  what's in your wallet and the difference becomes one entry ("Cash spent,
  not logged"); the bell suggests it once a month. Without Cash,
  withdrawals count as spending, as today. The Cash side of a withdrawal is
  worked out from the bank's row, not saved as an entry of its own, so
  editing or deleting the row moves the cash with it.
- **Account on each entry.** New entry and Edit ask which account (default:
  the last one used); imports use the statement's account, or ask when the
  statement doesn't show one; payments read from apps take an account when
  the alert names its last four digits.
- **Your own transfers, paired.** A debit in one of your accounts and a
  credit of the same amount in another, within two days, are one transfer:
  both money moved ("My accounts"), with no rule to set. Paired on their own
  when a narration names the other account's last four digits or "self",
  or both name you; otherwise suggested in To review ("Between your
  accounts?"). `services/ownTransfers.ts`, checked like `reversals.ts`.
- **Balances on Home:** under the total, each account's balance and Cash's;
  tapping one opens Vault with its entries.
- **Plans:** Essential keeps one bank account; Cash doesn't count towards it.

## Money sent to family in Pulse

Money moved to payees marked Family stays out of spending, and now shows in
Pulse's overview as its own outflow: this month, against last month, and who
it went to. Tapping it opens Money moved's Family list. Flow's money diagram
shows it as an outflow too.

## Onboarding

New members get a short set-up right after creating their account (and
anyone signing in to an empty wallet that has never seen it). Each step has
Skip; Back works; progress dots at the top; the mascot leads.

1. **Welcome:** what Wall-ette does, and what stays private (read on your
   device, no bank login, no ads).
2. **You:** your name (for Hub and family; Google's name or the email's
   first part to start) and currency.
3. **Your money:** add your bank accounts (as above) and Cash if you use it.
4. **Bring it in:** import a statement, turn on payments from apps
   (Android), or start by hand. The choice opens when set-up ends.
5. **Your month:** a savings goal and up to three budgets, with the
   categories people use most; pay day if you know it (Left to spend uses
   it until it can see your pay).
6. **Keep it safe:** fingerprint or face unlock (Android), how soon to lock,
   two-factor sign-in.
7. **Family and friends:** start your family (1.9.0), or invite a friend to
   Hub.
8. **Done:** Home, with a **Getting started** checklist for what was
   skipped; it goes when done or dismissed.

Saved in settings (`onboarding: { version, done, at }`), so it shows once
per account, on any device. Existing members don't get the steps; Home's
checklist offers what's new to them (accounts, Cash, two-factor, family).

## Invite links that open the app

`https://wall-ette.com/app/join/<CODE>` (and family links in 1.9.0) open the
Android app straight away when it's installed:

- `hosting/.well-known/assetlinks.json` with `com.wallette.app` and the
  SHA-256 of every key that signs a copy people install (Play's app signing
  keys, the upload key), and `com.wallette.app.test` with the keys that sign
  test builds. Firebase Hosting ignores dotfiles (`"**/.*"` in
  firebase.json), so `.well-known` has to be let through.
- An `android:autoVerify="true"` intent filter for https wall-ette.com
  `/app/join/` beside the `wallette://` one, which stays for older links.
- Needs a hosting deploy (the owner's go).

## Family mode (1.9.0)

### Members who sign in

- **A family** has a name and up to 10 members, each with their own
  Wall-ette account (18 and over, as the terms say; children are profiles,
  below). The one who starts it can invite, rename and remove; anyone can
  leave. Invites are links, as in Hub (`familyInvite`, `familyInvitePeek`,
  `familyJoin`, `familyRevokeInvite`; `forgetFamily` on account deletion).
- **Each member chooses what the family sees,** and can change it any time:
  nothing; monthly totals by category (spent, in, kept, money sent to
  family); or every entry (date, payee, category, amount). Written by the
  member's own device to the family's documents, only the months and level
  they chose; the family never reads a member's wallet.
- **The family page** (Home's third mode: Personal, Family, Hub): this
  month's household spending, income and savings, by member and by
  category, with household budgets later. Money sent between members is
  money moved in each wallet, so the household counts it once; payees that
  match a member's name are offered as Family.
- **Data:** `families/{id}` (name, createdBy, memberUids, set by the
  server), `families/{id}/members/{uid}` (name, role, share level),
  `families/{id}/months/{uid}_{YYYY-MM}` (that member's month as shared).
  Rules: members read the family; each member writes only their own months
  and their own share level.

### Profiles you manage

- For family members who don't sign in (a child, a parent): a profile
  inside your account, with its own accounts, Cash, entries, imports and
  budgets. Switch profiles at the top of Home; the family page counts them
  in the household.
- **Data:** the same wallet layout under `users/{uid}/profiles/{pid}`
  (`settings/preferences`, `months/`). The wallet store takes the wallet's
  root instead of assuming `users/{uid}`. Payments read from apps, Hub and
  plans stay with your own wallet.
- Backups, export and Delete account cover profiles too.

## Order of work

1. This plan.
2. Two-factor: Firebase switch, the sheet, verification and re-sign-in,
   support script, sign-in paths checked on web and the emulator.
3. Accounts and Cash: data, Accounts page, New entry, import, own transfers,
   Home; check scripts for balances to the paisa with Cash and transfers.
4. Money sent to family in Pulse.
5. Onboarding and the Getting started checklist.
6. Invite links that open the app.
7. 1.8.0: checks, emulator, release notes, privacy policy; deploys on the
   owner's go.
8. Family mode (1.9.0), members first, then profiles.

## Status (29 November 2026)

1.8.0 (versionCode 21) is committed on `feature/1.8.0` and on the PC:
4f2b323, and b8c2359, which fixes set-up never showing on a device that
already had the settings cached (it now asks the server once). The test
build is on the test emulator, where set-up shows for an empty wallet.

- **Two-factor:** TOTP switched on in Identity Platform; the sheet in Self →
  Account (email check, recent sign-in, QR or key, code), the code step at
  sign-in, `scripts/mfa-admin.mjs` for a lost app. Still to do: a real
  enrolment on a phone or the web (the Auth emulator has no TOTP).
- **Accounts and Cash:** as planned, plus: withdrawals are money moved from
  the day Cash is counted (that day's are in the count, so the Cash side
  starts the next day); Cash can't be archived; Left to spend leaves Cash
  moves out; backups carry Cash, names, refused pairs, the name and the pay
  day; the CSV export gains an Account column; short names ("Equitas
  ••5678") on chips and rows; the bell reminds you to count your cash.
- **Family money in Pulse:** "Sent to family" (the month, against the month
  before, who it went to) opening Money moved's Family payees; Flow's story
  and diagram show it as an outflow ("To family").
- **Set-up:** the eight steps, Home's Getting started and New in Wall·ette,
  your name in Self, the pay day in Left to spend. Checked in the browser
  and against the emulators (new accounts get it; members from before never
  do, also on a new device).
- **Invite links:** `android/assetlinks.json` (Play's three app signing
  keys and the upload key; the test build's debug key), served from
  `.well-known/` by the hosting build, and the verified intent filter.
- **Docs:** release notes, TECH_SPEC, PLAY_SUBMISSION's Data safety rows
  (two-factor, the name, accounts), the privacy page's text.

Waiting on the owner:

- A real two-factor enrolment, with an account whose email is verified.
  Versions up to 1.7.0 can't answer the code step, so a spare account is
  safer until 1.8.0 is everywhere.
- The test build on the phone, once it's connected.
- A hosting deploy, `npm run deploy` on the PC: the site's privacy text, the
  web app and `assetlinks.json`. Invite links open the app only after it.
- Play's Data safety: Name is now anyone's (still optional, not shared),
  with Personalization added to its purposes. Two-factor adds nothing.
- Then the release bundle and Play. Family mode (1.9.0) comes after.
