# Plan: 1.11, your own bank's PDFs

**Status (1 Dec 2026):** 1.11.0 (versionCode 24) went to closed testing on
1 December with PDF set-up, "Your bank's own app" and screenshots blocked.
The same day the owner asked for screenshots to stay allowed until testing
is done, and found Your bank's own app wasn't what was wanted (making a bank's
statement reader in the app was), so 1.11.1 (versionCode 25) takes it out
again and leaves screen capture on. Production access opens about
9 December, after 14 days with 12 testers.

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

## 2. Your bank's own app (built in 1.11.0, removed in 1.11.1)

1.11.0 let a person add a bank app that isn't among the 26 read by name, from
its own payment notifications (commit a055c5e: the reader looked at
notifications for a rupee amount only while "Add your bank's app" was open,
never at messaging apps; an added app's payments asked "Add this?" until
three were added). The owner found it wasn't what was wanted, so 1.11.1
reverts it whole: the screen, the reader's looking and added apps, the
checks, and its text in the disclosure, the privacy page and the release
notes. If it comes back, revert the revert.

On the web, Your data lists Payments from your apps (it was hidden there),
and its screen says it works in the Android app, since a browser can't read
the phone's notifications, with Import a statement and Add an entry (and Get
it on Google Play once the listing is public).

## 3. Testing now, public later

- `BLOCK_SCREEN_CAPTURE` (`MainActivity.java`) stays false while the app is
  tested (owner, 1 Dec 2026: "until the development is done / testing phase
  is complete"). 1.11.0 (24) had it on; 1.11.1 (25) turns it off again. Turn
  it on in the build that goes to production, with a release note.
- `PLAY_LISTING_PUBLIC` (`utils/site.ts`) stays false until the listing is
  live, then true with a website deploy.
- 1.11.1: versionCode 25, versionName 1.11.1. Its release note is the PDF
  set-up; 1.11.0's entry is folded into it, since 24 only reached testers.
- The privacy page covers PDF set-up; PLAY_SUBMISSION 5g has the Play side
  (Data safety: nothing new; no new permissions).

## Order of work

1. `pdfGrid.ts` and its check; then the import and the set-up screen.
2. Adding a bank's app (removed again in 1.11.1).
3. Switches, notes, legal text; every check; the emulator; the PC.
