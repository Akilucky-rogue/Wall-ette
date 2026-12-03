# The 3 December 2026 review

The owner's review of 1.13.0 (27), and how each point was handled. Everything
here ships to Android, iPhone and the web together, as **1.14.0 (28)** (the
owner's choice, 3 Dec 2026; release notes in `services/releaseNotes.ts`).

## Decisions (the owner's answers)

| Question | Answer |
|---|---|
| The account icon beside the bell | A menu; Account leaves the bottom bar (Home, Vault, Pulse, Splitz) |
| Splitz | Centred on wide screens, a fresh look, new features: itemised bills, settle-up reminders, group summary and export, recurring group costs |
| Category order | A to Z within Income, Expense and Transfer |
| Statements | Payees or categories wrong; some banks don't import (samples to follow from the owner); wrong kind of money |
| Reading the owner's web-app data | Yes, read-only in Chrome; no names or amounts from it in code |

## Done

| Point | Where |
|---|---|
| iPhone screens cut off on the right | Safari zoomed into 15px fields; `maximum-scale=1` on iPhones only (index.html) |
| Money Moved is now Review | VaultTabs, MoneyMoved, copy across the app |
| Vault: Flow, Review, Story, Goals in a pill | `components/vault/VaultTabs.tsx`, `components/ui/PillSwitch.tsx` |
| Face ID / fingerprint offered first when locked | `components/app/SecurityLock.tsx`, `utils/biometric.ts` (asks once the app is in front, and on each return) |
| Split is Splitz | `utils/platform.ts` `SPLIT_NAME` |
| Categories under Income, Expense, Transfer, A to Z, with search | `components/home/CategoryPicker.tsx`, `types.ts` `categoriesByHead` |
| Any category in Review | `components/vault/MoneyMoved.tsx`, `components/vault/ReviewPayees.tsx` |
| Ask Wall·ette beside the bell, Coming soon page | `components/home/AskWallette.tsx` |
| Pulse has the pill, the bell and Ask Wall·ette | `components/pulse/SpendAnalysis.tsx` |
| New entry fits a computer and a phone | `components/home/NewEntry.tsx` (typed amount and Enter on 1024px and up; keypad on phones) |
| Home: cards, Quick services, Recent, then the rest | `components/home/Dashboard.tsx` |
| Account menu beside the bell | `components/account/AccountMenu.tsx`, `components/home/HomeBar.tsx` |
| Statement accuracy: shops told from people | `services/merchantHints.ts`, `services/review.ts` (small payees grouped, filed in one tap) |
| The web app fits the screen | Family and Shared centred; Review in two columns on computers; page height follows a phone browser's toolbars (`100dvh`) |

## Splitz

A fresh look: each screen opens on the wallet (its key figure) like the rest
of the app. The front page fills a computer's width in two columns: where you
stand across every group, Add expense / Settle up / New group / Add a person,
what's waiting for you, groups as tiles, people, recent activity and settings.
A group: your balance, Add expense / Settle up / Summary / Monthly cost, what's
waiting, who owes whom (with Remind), every month, and activity by month.

| Feature | How | Data |
|---|---|---|
| Itemised bills | Split → Items: each line, its price and who had it; the rest of the bill (tax, service, tip) or a discount shared in proportion (`services/hub.ts` `splitItemised`) | Saved as `split: { how: 'amounts', parts: <each share>, lines }`, so 1.13.0 apps read and edit it as exact amounts |
| Every month (recurring costs) | "Repeat every month" on a new expense, or Monthly cost; the first app to see a month due adds it (`hubStore.ts` `addRepeatMonth`, a transaction under the id `<repeat>-<YYYY-MM>`, so it's added once) | `hubGroups/{g}/repeats/{id}`; items carry `repeat` |
| Settle-up reminders | Remind (on whoever owes you): WhatsApp or any app, with the amount and your UPI ID; and, when they use Wall·ette, a reminder in Splitz and the bell (`RemindSheet`, `services/hubAttention.ts`) | `hubGroups/{g}/nudges/{from_to}`: from your own member only; cleared once settled |
| Summary and export | By person, category and month; a spreadsheet (CSV) and a page to print or save as PDF (`services/hubSummary.ts`) | None: worked out on the device |

Checks: `check-hub.mjs`, `check-hub-summary.mjs`, `check-hub-attention.mjs`,
`check-notifications.mjs`, and on the emulator `check-hub-rules.mjs`.

**Deploy:** monthly costs and reminders need the new Firestore rules:
`npx firebase-tools deploy --only firestore:rules --project wall-e-7a113`
(the owner's go-ahead and command; `npm run deploy` does the website alone).
Until they're live the app reads neither (nothing breaks: the lists stay
empty, and adding one says it isn't allowed). No Cloud Functions change. A reminder reaches a friend's phone
as a notification only while Wall·ette is open or next opened; push
notifications to a closed app would need a server and are not part of this.

## Under-18 users (App Store age rating 4+)

The owner chose the App Store rating 4+ and to change the terms rather than
raise the rating to 18+ (App Store Connect: an app whose EULA has an age
minimum must pick a rating that matches it). Under-18s get their own account
only from a parent's or guardian's hand-over (the owner's choice), built now
for the App Store build. A lawyer approved the terms on 3 Dec 2026.

| Piece | How |
|---|---|
| Sign-up | Email, Google and Apple, in the app and on the website: "I'm 18 or over, and I agree…", recorded as `users/{uid}.ageConfirmed: 'adult'`. With a hand-over link waiting, no age yet (`'at-handover'`) |
| A parent's consent | The hand-over panel asks "Is Riya under 18?"; for a child, the parent ticks that they're 18 or over and the child's parent or legal guardian and agree. `handoverCreate` records `child`, `consentAt` on the link (refused while `config/app.childAccounts` is off, or without the tick) |
| Taking the wallet | An adult's link: "I'm 18 or over" (`over18`, `ageConfirmed: 'adult'`). A child's: a note that the parent agreed, `ageConfirmed: 'child'` |
| The consent record | A taken child's link stays when the parent's account is deleted, until the child's is (`forgetShares`, `keptAfterMakerLeaves`) |
| Terms and privacy policy | Draft wording and the lawyer's questions: project doc "Under-18 users: terms and privacy draft". The legal pages' wording, approved by a lawyer on 3 Dec 2026, is on `next` (it was branch `terms-under-18`) |

Checks: `check-handover.mjs` (28) and on the emulator
`check-handover-server.mjs` (63); harness `under18-shots.cjs`.

**Switching it on (owner, in order):** a lawyer reviews the draft (approved
3 Dec) → the terms on `next`, and the website deployed → set `childAccounts` to
`true` in the Firestore document `config/app` (console). Until then the
panel shows no under-18 question and the server refuses children's links.

**Deploy:** the hand-over functions changed (backwards compatible: 1.13.0
apps keep working): `npx firebase-tools deploy --only functions:handoverCreate,functions:handoverPeek,functions:handoverAccept,functions:forgetShares --project wall-e-7a113`
(the owner's go-ahead and command). No rules change.

## Left

- Statement reading for the banks that don't import: waits for the owner's samples.
- Test every screen: Android emulator, iPhone (TestFlight), phone and desktop browsers.
- App Store distribution: listing, age rating, App Privacy (unpublished), price and availability are filled in. The owner: upload the screenshots, publish App Privacy, the terms for under-18s (above), the publisher wording, the build, the reviewer's login, Submit (project doc "App Store submission").
- After the review: Flow in a business's words; a balance sheet for advisers in Shared; loan schedules (an EMI's interest and principal).
