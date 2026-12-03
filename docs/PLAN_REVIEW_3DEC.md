# The 3 December 2026 review

The owner's review of 1.13.0 (27), and how each point was handled. Everything
here ships to Android, iPhone and the web together; the version stays 1.13.0
until the owner names the next one (the next upload needs versionCode 28).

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
| Vault: Flow, Review, Story, Goals in a pill | `components/VaultTabs.tsx`, `components/ui/PillSwitch.tsx` |
| Face ID / fingerprint offered first when locked | `components/SecurityLock.tsx`, `utils/biometric.ts` (asks once the app is in front, and on each return) |
| Split is Splitz | `utils/platform.ts` `SPLIT_NAME` |
| Categories under Income, Expense, Transfer, A to Z, with search | `components/CategoryPicker.tsx`, `types.ts` `categoriesByHead` |
| Any category in Review | `components/MoneyMoved.tsx`, `components/ReviewPayees.tsx` |
| Ask Wall·ette beside the bell, Coming soon page | `components/AskWallette.tsx` |
| Pulse has the pill, the bell and Ask Wall·ette | `components/SpendAnalysis.tsx` |
| New entry fits a computer and a phone | `components/NewEntry.tsx` (typed amount and Enter on 1024px and up; keypad on phones) |
| Home: cards, Quick services, Recent, then the rest | `components/Dashboard.tsx` |
| Account menu beside the bell | `components/AccountMenu.tsx`, `components/HomeBar.tsx` |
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

## Left

- Statement reading for the banks that don't import: waits for the owner's samples.
- Test every screen: Android emulator, iPhone (TestFlight), phone and desktop browsers.
- App Store distribution: listing text, screenshots (1206 × 2622), privacy answers; the owner fills App Store Connect and presses Submit.
- After the review: Flow in a business's words; a balance sheet for advisers in Shared; loan schedules (an EMI's interest and principal).
