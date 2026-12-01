# Plan: 1.11.0, the first public release

**Status (1 Dec 2026):** built (versionCode 24): your own bank from PDF
statements, your bank's own app for payments, and the switches for a public
release. 1.10.0 is on the closed test; production access opens about
9 December, after 14 days with 12 testers. 1.11.0 is the version that goes
public.

## 1. Your own bank from a PDF statement

Up to 1.10.0 a bank Wall-ette can't read is set up from its Excel or CSV
statement (`docs/PLAN_YOUR_BANK.md`); a PDF from such a bank goes to the
generic line reader, whose rows say "verify amounts". Many banks give only
PDFs, so PDFs get the same set-up and the same proof.

- **A PDF as a sheet** (`services/pdfGrid.ts`, pure, tested in Node): pdf.js
  gives each piece of text with its place on the page. Pieces at one height
  make a line; each line is one row of the sheet, so a row number means the
  same line whatever is chosen. Above the heading row, a line's cells are
  split where the gaps are. The heading row's words (with a second line of
  heading, as in "Withdrawal / Amount") give the table's columns; every line
  below is cut into those columns, a piece going to the column it overlaps
  most. Then `services/bankProfile.ts` reads it exactly as it reads a sheet:
  the heading signature, the guessed columns, wrapped descriptions carried on
  to the row above, the running-balance proof and the saved set-up.
- **Page furniture:** text repeated on two pages or more at the same height
  (the bank's name and address, "Page 2 of 5", a customer's name at the top of
  every page) and the lines above the heading repeated on later pages are
  blanked, so they never join a description. Nothing is moved, so row numbers
  hold.
- **Choosing the heading row** rebuilds the sheet below it (the set-up screen
  takes a `regrid`), since the columns come from it.
- **Saved:** the same `users/{uid}/bankProfiles` document as Excel and CSV,
  no new field, so the rules don't change. A PDF's heading signature differs
  from the same bank's Excel one, so each gets its own set-up.
- **Import order for a PDF:** the built-in layouts (IDFC FIRST, Kotak,
  Saraswat, Union Bank, SBI), then a saved set-up whose heading row is in the
  PDF, then the set-up screen with the heading and columns guessed. The
  generic reader stays only for a PDF with no table to set up.
- **Checks:** `scripts/check-pdf-grid.mjs` on made-up PDFs (positioned text in
  three layouts, wrapped descriptions, two-line headings, repeated page
  furniture, right-aligned amounts that start left of their heading, totals
  and an opening balance row): each proves with the right columns, wrong ones
  are caught, a saved set-up finds the next statement, and nothing above the
  heading row is saved.

## 2. Your bank's own app, for payments

1.10.0 reads 26 apps by name. A bank app that isn't on the list can be added
by the person, from its own notifications (Self → Your data → Payments from
your apps → Add your bank's app).

- **Finding it, without listing installed apps:** Google Play treats the list
  of installed apps as personal and sensitive, so Wall-ette doesn't read it
  (no `QUERY_ALL_PACKAGES`, no new `<queries>`). While the sheet is open the
  reader (`PaymentAlertListener.java`) looks at the notifications already
  showing and those that arrive, and lists the apps whose notification shows
  a rupee amount and no OTP. It keeps only the app's package and the name the
  notification carries (`android.appInfo`), never the text; looking stops
  when the sheet closes (or after ten minutes unless the open sheet asks
  again), and what was found is forgotten.
- **Never a messaging app:** a list of messaging, chat, email and dialer apps
  (`NEVER_READ` in `services/paymentAlerts.ts`, `NEVER` in the reader), the
  phone's default SMS app, apps Android files as social, and any notification
  that is a message, email, call or conversation are never offered and never
  read, even once added: the reader checks again on every notification, and
  the app reads an added app's notice only when the reader marks it added
  and its package is allowed. Play doesn't allow SMS data to be derived by
  other means.
- **Kept on the phone:** the apps added (package and name, ten at most) stay
  in the reader's storage on the phone, not in the account, so the list of a
  person's apps never leaves the device. Entries say they came from "your
  bank's app" (`via: 'bankapp'`), not which one.
- **Learning** (`services/addedApps.ts`): an added app's payments ask "Add
  this?" (with what was read and why) until three of them have been added as
  read; after that its clear ones are added with Undo, like a listed bank's.
  Not a payment, or Undo on one it added, sends the app back to asking for
  three more. Doubtful ones, "Ask me first", a payment another app already
  added and one like an entry in the wallet are asked about as for any app.
  The counts are kept on the phone (the app and the closed-app page share
  them).
- **Remove** in the same screen: its notifications not read yet and its count
  go with it.
- **On the web:** Your data lists Payments from your apps too (it was hidden
  there), and its screen says it works in the Android app, since a browser
  can't read the phone's notifications, with Import a statement and Add an
  entry (and Get it on Google Play once the listing is public).
- **Checks:** `check-payment-alerts.mjs` (an added app's notice is read like a
  listed bank's only when marked added; messaging, chat and email apps never;
  the reader's never-read list matches the app's; which packages can be
  added), `check-captured.mjs` (asks until trusted, trust lost on Not a
  payment or Undo, the count stored safely), and the screens
  (`ui-harness/bank-app-shots.cjs`: finding, adding, removing, the reader
  off, learning, trusted, Undo).

## 3. The public release

- `BLOCK_SCREEN_CAPTURE = true` (`MainActivity.java`), off since 1.7.0 for
  testers (agreed 29 Nov 2026). Debug and test builds still allow
  screenshots.
- `PLAY_LISTING_PUBLIC` (`utils/site.ts`) stays false until the listing is
  live, then true with a website deploy.
- Release notes (`services/releaseNotes.ts`, 324 of 500 characters), the
  privacy page (your own bank's PDFs; adding a bank's app), PLAY_SUBMISSION
  5g (Data safety: nothing new; no new permissions; installed apps not
  read), versionCode 24, versionName 1.11.0.

## Order of work

1. `pdfGrid.ts` and its check; then the import and the set-up screen.
2. Adding a bank's app: the reader (Java), the plugin, `paymentAlerts.ts`,
   `captured.ts`, the screen; checks.
3. Switches, notes, legal text; every check; the emulator; the PC.
