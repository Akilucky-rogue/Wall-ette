# Plan: your own bank

**Status (1 Dec 2026):** Excel and CSV built for 1.10.0, as below; PDFs and
bank apps for 1.11.0 (`docs/PLAN_1.11.0.md`). Designed 25 Nov 2026.

As built:

- `services/bankProfile.ts` (no React, Firebase or xlsx): the heading row's
  signature (headings lower-cased, any digits as `#`, so a date or an account
  number never goes in one), guessing the heading row and the columns,
  reading every row with a layout, and the proof. `IDFCBankParser.parseExcel`
  throws `NoTableError` when it finds no table; `readGrid` gives the sheet
  from A1 (a CSV's cells as written, so 01/10 stays 1 October).
- **Reading:** rows with no date and a description only carry the row above's
  description on; rows with money and an empty date are on the row above's
  day; "Opening balance" and "Closing balance" rows, totals, blank rows and
  the heading row repeated at page breaks are skipped as transactions.
  Balances may be on some rows only: the rows between are checked at the
  next balance. Newest-first statements are read either way round.
- **The proof:** with a balance column, every balance follows from the one
  before to the paisa, the closing printed apart from the rows (a "Closing
  balance" row or a summary) agrees, and every row with money on it was
  read. Without one, printed opening and closing balances prove it;
  otherwise the person ticks that the totals match. A broken row is shown
  with its numbers and a hint ("Money out and Money in look swapped").
- **The heading row** must be right above the table (four rows at most), so
  a row above it, which can carry a name or account number, is never saved.
- **Saved:** `users/{uid}/bankProfiles/{id}`: `v`, `name` (renamable),
  `bank` (accounts are named after it, so renaming never moves statements),
  `signature`, `columns`, `dates` (`dmy`/`mdy`), `amounts`
  (`split`/`drcr`/`signed`), `createdAt`, `updatedAt`. Twenty at most. Rules
  check the shape (`bankSetupShape`); deleting the account deletes them (the
  app, and `forgetProfiles` on the server).
- **Import:** a matching set-up reads the statement straight into the
  review ("Your bank: read with your Axis Bank set-up", Change set-up); one
  that no longer adds up opens the set-up with its choices and a note.
  Self → Your data → Banks you've set up: rename or forget.
- **Also:** a standard table from a bank other than IDFC FIRST, HDFC and
  Equitas is named by its IFSC or name (up to 1.9.0 it was taken for IDFC
  FIRST); the receipt says CSV for CSV files.
- **Checks:** `scripts/check-bank-profile.mjs` (178),
  `scripts/check-bank-profile-rules.mjs` on the emulator (41); the screens in
  the harness (`bank-setup-shots.cjs`, 27).

People whose bank Wall-ette can't read yet set it up once: they say which
column is which, Wall-ette proves the mapping against the statement's own
balances, and saves it to their account for every later statement from that
bank. Only the layout is saved, never a row.

## Excel and CSV statements (first)

- **Where it starts.** `IDFCBankParser.findColumns` looks for a row with Date,
  Debit (or Withdrawal) and Credit (or Deposit). When it finds none, the
  import stops today with "Could not find the transactions table". Instead,
  the set-up sheet opens.
- **The sheet.** The first dozen rows as a grid. The person taps the heading
  row, then picks: Date (the format is guessed from the cells and shown for
  confirming), Narration (one column, or two joined), Money out and Money in,
  or one Amount with a Dr/Cr column or a sign, Balance (strongly suggested),
  and Reference (optional).
- **Proof before anything is added.** With a balance column, every row must
  give balance = previous balance + in − out to the paisa, and the last must
  match the closing balance when the file states one: the same check the
  built-in banks get (`statementCheck`). A row that breaks it is shown with
  its numbers so the mapping can be fixed. Without a balance column the
  sheet shows totals in and out, and the person confirms them against the
  statement.
- **Saved.** `users/{uid}/bankProfiles/{id}`: name, the heading signature
  (the heading cells, normalised and joined), column choices, date format,
  amount mode, created date. No rows, amounts or names. Rules: the owner
  reads and writes their own; shape and size checked (under 4 KB). Account
  deletion removes them.
- **Next time.** A file whose heading signature matches a profile imports
  with no questions; the review says "Read with your <name> set-up", with
  "Change set-up". Profiles are listed in Self → Your data to rename or
  delete.
- **CSV.** The xlsx library already reads CSV; the file picker gains `.csv`.
- **Checks.** `scripts/check-bank-profile.mjs` on made-up statements in three
  layouts (separate in/out columns; one amount with Dr/Cr; one signed
  amount): a right mapping passes the balance proof, wrong ones are caught,
  and signatures match across files of different lengths.

## PDF statements

From 1.11.0 a PDF from a bank with no built-in layout is set up the same
way: `services/pdfGrid.ts` turns its positioned text into a sheet (a row per
line, the heading row's columns), and the set-up, the proof and the saved
layout are the ones above (`docs/PLAN_1.11.0.md`). The generic line reader is
left for a PDF with no table to set up.

## Bank apps (once notification capture ships)

SMS capture is parked (see `PLAN_1.6.0.md`), so new banks arrive through
their apps' notifications instead. A bank's app that isn't on Wall-ette's
allowlist can be added in Self → Your data (never a messaging app). Its
first payments wait as "Add this?" with what the parser read; corrections are
kept per app as small hints (which amount is the payment, where the payee
sits). The notification text stays on the phone.

## Later, opt-in: share a layout

With the person's OK, send only the heading signature and the mapping (no
rows, amounts or names) to a `bankLayouts` collection that only functions
write. Each is reviewed by hand before it becomes a built-in bank.
