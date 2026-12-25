# 1.7.0 plan: Hub, splitting with friends

Agreed on 28 November 2026: 1.6.1 ships the fixes first, and Hub comes in
1.7.0. Hub is Wall·ette's Splitwise-style mode: groups and friends, shared
expenses, who owes whom, and settling up, tied to your own wallet.

## Decisions

- **Who gets it.** Essential and Plus, with the free first month every new
  member gets. While paid plans are off, Hub is open to everyone, like the
  rest of the app (`planRules.ts` `canSplit`). Without a plan, groups stay
  readable, invites open and debts can still be settled; nothing new is
  split.
- **Linked to the wallet.** Your share of a shared expense is your spending;
  the rest of what you paid is owed to you (money moved, not spending), and
  money friends pay you back is not income. Pulse, Home and Rewind count
  your share only.
- **Where it lives.** Hub is Home's other mode: a Personal / Hub switch at
  the top of Home, where the currency pill was (decided 28 November 2026).
  The dock keeps four tabs, with Home lit in both modes; Android's back and
  a swipe right from Hub go to Personal. The currency is chosen only in
  Self → Appearance.
- **No contacts permission.** Friends start as name-only placeholders. You
  invite them with a link you send yourself (WhatsApp or the share sheet),
  so their number never reaches Wall·ette. A friend who opens the link signs
  in and claims their placeholder, adding their own UPI ID if they want to be
  paid back by UPI. Links are scoped to one group, expire after 14 days and
  can be revoked. Nothing about a member (UPI ID included) is shown to anyone
  outside the group. Research: Play's Contacts Permission policy (27 January
  2027) says invite and transact flows "typically should not request" the
  permission; India's DPDP Act covers non-users' numbers.
- **Settling up is push-only.** "Pay ₹X" opens a `upi://pay` intent to the
  friend's UPI ID (NPCI ended P2P collect requests on 1 October 2025). The
  UPI app's answer is only a hint, so a UPI settlement stays pending until
  the person paid confirms it. Cash and other settlements are recorded
  directly.
- **No interest, no lending.** Hub records splits and repayments only. No
  interest-bearing IOUs: Play's Financial Services policy treats P2P lending
  as a personal loan.
- **Money in paise.** Amounts are whole paise in Hub documents, and every
  split adds up to the expense exactly (the odd paise go to the largest
  remainders, then in member order).

## What it does

- **Groups** (a trip, a flat) and **people** (a group of two, shown under
  People). Up to 50 members.
- **Expenses**: who paid, the amount, the date, a title, a category, and the
  split: equally (among chosen members), exact amounts, percentages or
  shares. Edit and delete (deleted items stay in the activity, struck out).
- **Balances**: each member's net in each group, your total across groups,
  and per person across every group. **Simplify debts** (on by default)
  turns a group's balances into the fewest payments.
- **Settle up**: record a payment (cash, UPI, other) between two members; or
  Pay by UPI, which records it as pending until confirmed.
- **Activity**: every expense and settlement, newest first.
- **Wallet link**: "Split this" on a Vault entry starts a Hub expense with
  its amount, date and payee, and links the two; your shares of expenses
  others paid can go into your wallet as spending; a settlement can be
  linked to the payment in your wallet that made it.
  As built (services/hubLedger.ts): a linked payment counts your share
  (from Hub as it is now, else the share saved on the entry) and the rest
  is "Split with friends", money moved; the wallet's `ledger` shows it as
  two parts that add up to the payment, so balances don't change. Your
  shares of what friends paid are entries of their own in `counted` (Pulse,
  Home, Rewind, budgets), never in the balance or the Vault; "Your shares
  in Pulse" in Hub turns them off, and then what you pay friends back
  counts as spending instead. A settlement linked to a wallet entry is
  money moved. Expenses you paid in Hub suggest the matching payment in
  your wallet to link, and so do settlements. Data Studio's statement and
  CSV show a split payment as its two parts; your shares of friends'
  payments aren't in them (no money moved).

## Data (Firestore)

```
hubGroups/{groupId}
  name, kind: 'group' | 'pair', createdBy, createdAt, updatedAt,
  memberUids: [uid…]            // who can read and write; added by the server only
  simplify: boolean
hubGroups/{groupId}/members/{memberId}
  name, uid?, upi?, left?, addedBy, addedAt
hubGroups/{groupId}/items/{itemId}
  kind: 'expense' | 'settle', title, amount (paise), date ('YYYY-MM-DD'),
  paidBy (memberId), to? (settle), split? { how, parts }, owed { memberId: paise },
  category?, note?, status? ('pending' | 'confirmed'), method?, deleted?,
  createdBy, createdAt, updatedAt
hubInvites/{code}               // server only
  groupId, memberId?, createdBy, createdAt, expiresAt, revoked?
```

Member ids are random and stay put; a placeholder that is claimed keeps its
id and gains a `uid` (set by the server, never by the app), so no expense
has to be rewritten. A member's UPI ID can be changed only by that member's
own account, so nobody can redirect someone else's repayments.

Functions (us-central1, beside the database): `hubInvite` (a link for a
group, optionally for one placeholder; the same link comes back while it has
a week left), `hubInvitePeek` (what a link is for: the group, who invited,
the friends not yet joined; signed-in only), `hubJoin` (claim a placeholder,
come back to the member you left, or join as a new member; a pair takes its
one friend only), `hubRevokeInvite` (one link or all of a group's), and
`forgetHub` when an account is deleted (its solo groups go; in the others it
leaves, keeping only its name; from 1.15.2 "Former member" and no account
code, in the groups it had left before too). Rules: members read and write their groups
and items; anyone else, nothing; invites are server-only. Leaving a group
drops your UPI ID from it.

Links: `https://wall-ette.com/app/join/<CODE>` (10 characters, no 0/O or
1/I/L) opens the web app, which keeps the code through sign-in and shows the
invite in Hub. On an Android phone's browser it offers "Open in the
Wall·ette app" (`wallette://join/<CODE>`, an intent filter in
AndroidManifest.xml). Verified App Links (the https link opening the app
straight away) need the Play app signing certificate's SHA-256 in
`/.well-known/assetlinks.json`: a later step.

## Order of work

1. `services/hub.ts`: splits, balances, simplify, in paise, with
   `scripts/check-hub.mjs`.
2. `services/hubStore.ts`: Firestore reads and writes, rules in
   `firestore.rules`, `scripts/check-hub-rules.mjs` on the emulator.
3. Screens: Hub on Home (groups, people, your total), a group (balances,
   activity, add expense, settle up), the expense form, members and invites.
4. Functions: invite, join, revoke; the join screen on web and Android.
5. Wallet link: Split this, your shares as spending, settlements linked.
6. Plan gate, privacy policy and Data safety (other members' names and the
   UPI IDs members add), release notes, checks, emulator and phone tests.

Deploying rules, functions and hosting needs the go-ahead each time.

## Shipping 1.7.0

Done on `feature/hub`: everything above, with its checks (check-hub,
check-hub-rules, check-hub-server, check-hub-invites, check-hub-ledger,
check-plans) and the 1.7.0 notes (versionCode 20).

Each step below needs the go-ahead when its time comes:

1. Deploy the Firestore rules and the functions:
   `npx firebase-tools deploy --only firestore:rules,functions --project wall-e-7a113`
   (no new indexes: Hub's queries use single-field ones). Hub can't work
   on a phone until then, so try it on a test build afterwards: two
   accounts, a group, an invite, a split from the Vault, settling up.
   Done on 28 November 2026; the test build (1.7.0) is on the phone for
   that try-out.
2. The website with the new privacy policy and terms (Hub sections): set
   the "Last updated" date in LegalPage.tsx and `TERMS_VERSION` (app and
   site) to the deploy day, then `npm run deploy`. The site's plan lists
   (pricing, features, FAQ) should say Essential includes Hub once 1.7.0
   is out. Done on 29 November 2026: both pages dated that day,
   `TERMS_VERSION` 2026-11-29, Essential's lists name Hub, and the web app
   at /app is 1.7.0.
3. Play Console: Data safety as in PLAY_SUBMISSION.md 5d; the release notes
   from services/releaseNotes.ts. Done on 29 November 2026: 1.7.0
   (versionCode 20) uploaded with its notes, Data safety updated, and
   `release/1.7.0` pushed to GitHub.
4. Later, optional: verified App Links, so the https invite link opens the
   app straight away. Needs the Play app signing certificate's SHA-256
   (Play Console → App integrity) in `/.well-known/assetlinks.json` and an
   `autoVerify` intent filter for wall-ette.com/app/join.
