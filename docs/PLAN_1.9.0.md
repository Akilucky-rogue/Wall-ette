# 1.9.0 plan: family mode

Agreed in the 1.8.0 plan (docs/PLAN_1.8.0.md, "Family mode"): **both**
members who sign in and profiles you manage, members first. This file
records the decisions made while building it.

## A family

- **One family per account,** up to **10 accounts** (and, later in 1.9.0,
  profiles you manage). Accounts are 18 and over, as the terms say;
  children are profiles.
- **Started** from Home's Family mode by anyone not in a family; the starter
  is its **owner**. The owner invites, renames the family and removes
  members. Anyone can leave.
- **Leaving:** your member and the months you shared go. An owner who leaves
  hands the family to the member who has been in it longest; the last one
  out deletes it. Deleting your account is leaving.

## What each member shares

Each member chooses, and can change any time:

- **Nothing:** the family sees your name only.
- **Monthly totals:** for each month, spent, in, sent to family, moved within
  the household, and spending by category.
- **Every entry:** the totals, and each entry's day, payee, category, amount
  and kind (spent, in, family, household). Never notes, accounts, narrations
  or anything else.
- **From which month:** this month, the last 3 months or the last 12
  (`shareFrom`). Never more than 12 months back.

The numbers are the member's own Pulse numbers (`services/spend.ts`'s
classifier: payee rules, own transfers, Cash, Hub), so the family page and
your own Pulse agree to the paisa. They are written by **your own device**
to the family's documents, only the months and level you chose. Choosing
Nothing, leaving or being removed deletes them. The family never reads a
wallet.

**Money between members** is money moved in both wallets when both have the
other as a Family payee, so the household counts income and spending once.
A Family payment whose payee matches another member's name counts as
*moved within the household*, not *sent to family*, so the household's
"kept" isn't understated. The family page offers to mark members' names as
Family payees in your own wallet.

## The family page

Home's switch becomes **Personal · Family · Hub**.

- **No family yet:** what it is, Start a family (its name), and how to join
  (open the invite link someone sent).
- **The family:** a month switcher; the household's spent, in, kept and sent
  to family; spending by member and by category; the entries of members who
  share them; the members with what each shares; Invite (owner); settings
  (your name in the family, what you share and from when, rename and remove
  for the owner, leave).

## Data

- `families/{familyId}`: `name`, `createdBy`, `ownerUid`, `memberUids`
  (at most 10), `createdAt`, `updatedAt`. The app creates it with only
  itself in `memberUids`; only the server adds an account or changes the
  owner.
- `families/{familyId}/members/{uid}`: `name`, `role` (`owner` or `member`),
  `share` (`none`, `totals`, `entries`), `shareFrom` (`YYYY-MM`),
  `joinedAt`, `updatedAt`. You change your own `name`, `share` and
  `shareFrom`; the server writes `role`.
- `families/{familyId}/months/{uid}_{YYYY-MM}`: `member`, `month`, `level`,
  `spent`, `in`, `family`, `household` (whole paise), `byCategory` (paise by
  category), `entries` (level `entries` only), `updatedAt`. Written and
  deleted by that member only.
- `familyInvites/{code}`: server only. `familyId`, `createdBy`, `createdAt`,
  `expiresAt`, `revoked`.

## Server (`functions/src/family.ts`, callables in `index.ts`)

- `familyInvite` (owner): a link for 14 days; the same link comes back while
  it has a week or more left, as in Hub.
- `familyInvitePeek`: the family's name, who invited you, how many are in
  it, and whether you can join (full, or you're in another family).
- `familyJoin`: your name, what you share and from when. Refused when the
  family is full, you're in another family, or the link is spent.
- `familyRevokeInvite` (owner), `familyLeave`, `familyRemove` (owner), and
  `forgetFamily` when an account is deleted (as leaving).

Checked by `scripts/check-family.mjs`: the pure parts, and every callable
run against the Firestore emulator (the functions emulator can't start in
the cloud workspace, so the handlers are called directly).

## Rules

Members read the family, its members and its months; each writes only its
own member (`name`, `share`, `shareFrom`) and its own months; the owner
renames. Accounts join, leave and are removed through the server. Checked by
`scripts/check-family-rules.mjs`.

## Links

`https://wall-ette.com/app/family/<CODE>`: the Android app's verified
filter gains `/app/family/` (the domain is already verified, from 1.8.0);
the web app reads the code from the address, as Hub's `/app/join/`. The
invite waits through sign-in, as Hub's does. On 1.8.0 a family link opens
the web app.

## Profiles you manage

For family who don't sign in (a child, a parent): a wallet inside your
account, with its own accounts, Cash, entries, imports, budgets and set-up
of its own.

- **Data:** `users/{uid}/profiles/{pid}` (`name`, `createdAt`,
  `updatedAt`), and the same wallet layout under it:
  `settings/preferences` and `months/{YYYY-MM}`. A profile stores entries by
  month from the start (never the old one-document-per-entry layout). At
  most 5 profiles per account. Rules: the account's own, as its wallet.
- **The wallet's root:** `WalletProvider` takes the root (`users/{uid}` or a
  profile's) and is mounted again when you switch, so every screen reads the
  wallet you chose. The month store takes the root instead of the uid. The
  device's cache keys gain the profile (`key~pid_uid`), so signing out still
  clears them.
- **Switching:** at the top of Home (Personal): "You" or a profile, add,
  rename and delete. While a profile is open, Home says whose wallet it is.
  The choice is kept on this device.
- **Stays with your own wallet:** payments read from your apps (they wait
  until you switch back), Hub and its shares, plans, two-factor, the app
  lock, alerts.
- **In the family:** you add a profile you manage to your family (family
  settings, "Profiles you manage"); it's a member (`{uid}~{pid}`,
  `role: profile`, `managedBy`) with its own share choice and first month,
  written from your device while that profile's wallet is open. The family
  page shows it as "Managed by you" (or by its account's name). The family's
  10 are accounts; profiles come on top, and are never its owner.
- **Sharing less never waits:** choosing less for any member you look after
  (yourself or a profile: Nothing, totals instead of every entry, a later
  first month) takes the months out at once (`trimShared`), whichever wallet
  is open. Sharing more waits for that member's wallet to be open.
- **Out of the family:** its account or the family's owner takes a profile
  out (`familyRemove` with its key); leaving, or deleting the account, takes
  the account's profiles with it.
- **Deleting:** a profile (with its wallet) from the switcher, after a
  confirmation; the app takes it out of the family first, and the server
  catches any other way (`forgetProfileInFamily`). All of them go when the
  account is deleted (`forgetProfiles`, and `forgetFamily` takes out the
  profiles the account managed).
- **Backups and export:** of the wallet that's open.

## Not in 1.9.0

Household budgets (built after, for 1.10.0: below), more than one family per
account, joint accounts.

## Household budgets (1.10.0)

Asked for by the owner on 30 November 2026, after 1.9.0 was tried on the
phone. Built on 1 December.

- **What:** monthly budgets by category for the household, set by the
  family's owner and seen by every member, against the spending the members
  share (their months' `byCategory`, added up). Members who share nothing
  aren't counted, and the page says so ("From the 2 of 3 who shared").
- **Data:** `families/{id}.budgets`, category → paise, twenty at most, only
  spending categories from the app's list (`services/familyBudgets.ts`
  `BUDGET_CATEGORIES`); written whole by the owner (`setFamilyBudgets`),
  read through `asFamilyBudgets`, which leaves out anything else. Rules: the
  owner's update may change `name`, `budgets` and `updatedAt`;
  `familyBudgets` checks the categories and the count.
- **The family page:** Household budgets under the household's figures:
  each budget's spending, what's left or how far over, the fullest first;
  sand from 80%, rose when over, as personal budgets are; this month's bars
  carry a mark for how far through the month it is. The owner sees Change
  (and, with none yet, Set budgets); members see "Set by" the owner.
- **Setting them:** a sheet from the page or from Family settings: an amount
  a month for each category, in the currency shown; Add another offers what
  the household spent most on first.
- **Checks:** `scripts/check-family-budgets.mjs` (29: what's kept, the
  rules' categories equal the app's, 300 random households to the paisa),
  `check-family-rules.mjs` on the emulator (100, budgets 14 of them); the
  screens in the harness (`family-budgets-shots.cjs`, 15).

## Order of work

1. Server functions and their checks.
2. Rules and their checks.
3. The family store and the share writer (the numbers checked against
   Pulse's).
4. The family page, its sheets, links, set-up's step 7 and Getting started.
5. Profiles you manage.
6. Release: versionCode 22, notes, privacy text, TECH_SPEC, Data safety
   review, checks, screens.

## Status (30 November 2026)

1.9.0 (versionCode 22) is committed on `feature/1.9.0`, which starts from
`feature/1.8.0`, and is on the PC. The family's functions and the Firestore
rules were deployed on 30 November (all nine functions listed, the callables
answer). The test build is on the phone; Home's top bar now keeps the name
on phones, with the switch on a row of its own (91262dd).

- **Families:** the server (links, joining, removing, leaving, handing
  over, the last one out, deletion), the rules, the store, the share writer
  (numbers equal to the member's Pulse), the family page and its sheets,
  family links (`/app/family/`, App Links), set-up's step 7 and Getting
  started.
- **Profiles you manage:** wallets inside the account (switch at the top of
  Home), in the family as their own members, shared while their wallet is
  open; sharing less, for you or a profile, is taken out at once; deleting
  one takes it out of the family first. Delete account deletes them, from
  your own wallet (it asks you to switch back first).
- **Checks:** family 71, family server 70, family rules 86, profile rules
  24, family share 45, and the rest unchanged; on the emulators, family 20,
  profiles 30, months 44, set-up 9; screens, family 51 and profiles 45.
  Every other check script passes.
- **Docs:** release notes, TECH_SPEC, PLAY_SUBMISSION 5e (Data safety:
  nothing new to declare; names and shared months fall under what's
  declared), the privacy page (Family, deletion, children), the terms
  (Family and profiles), the deletion page; TERMS_VERSION 2026-11-30.

Waiting on the owner:

- ~~Trying the test build on the phone~~: done on 30 November (a family, a
  link over WhatsApp joined from a second test account, a profile in the
  family, sharing less). Home's account cards were added and tried the same
  day (a stack to swipe through; its swipes don't change tabs).
- A hosting deploy for the privacy page, the terms and the web app, with
  the release.
- Play: the Data safety review (section 5e), then the release bundle.

