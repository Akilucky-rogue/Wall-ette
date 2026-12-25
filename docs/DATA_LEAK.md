# If members' data may be leaking

What the owner runs, in order. Who has to be told, by when and in which words is in the owner's own
plan, not here. Everything below is `scripts/emergency.mjs`; nothing it does deletes what members
keep, and it asks before anything they notice.

## Before it ever happens

In Google Cloud Shell (console.cloud.google.com, the terminal icon at the top), signed in as the
project's owner:

```
git clone https://github.com/Akilucky-rogue/Wall-ette.git wallette && cd wallette
node scripts/emergency.mjs check
```

`check` changes nothing. It says whether the database and the server are open, that Google accepts
the closing rules, and how many members can be reached. If it works, so will the rest. Try it after
each release (`git pull` first).

## On the day

| | What | Command |
|---|---|---|
| 1 | Close what leaks. If you can't tell what that is, close everything | `node scripts/emergency.mjs close` |
| 2 | Save what the server wrote down, and take pictures of what you saw | the `gcloud logging read …` line that `close` prints |
| 3 | Sign out anyone whose sign-in may have leaked, or everyone if you can't tell | `node scripts/emergency.mjs sign-out --to <who>`, or `--all` |
| 4 | List who the members are, and keep the lines of the ones it's about | `node scripts/emergency.mjs people` |
| 5 | Tell them, by email and in the app | `node scripts/emergency.mjs tell --file message.txt --to <who>`, or `--all` |
| 6 | Open again, once the hole is closed and someone else has looked at the fix | `node scripts/emergency.mjs open` |
| 7 | See who hasn't seen the message in the app | `node scripts/emergency.mjs seen` |
| 8 | When it's over: take the message back, and delete the lists | `node scripts/emergency.mjs tell --off`, then delete `~/wallette-leak` |

`<who>` is email addresses or ids with commas between, or a file with one person on each line, such as
the lines you kept of the file `people` made. Files are in `~/wallette-leak`, outside this repo; to
have one on your computer: `cloudshell download <file>`.

The message file has a short title on its first line and the message under it, with an empty line
between paragraphs. One for everyone can be read by anybody, so it names nobody. While Wall·ette is
closed, it shows on the closed page in place of "We closed it while we look into a problem"; once
it's open, everyone who had joined sees it once, and it stays in their bell until `tell --off`.
Nothing here sends email: put the addresses in Bcc (Gmail takes 500 a day).

## What closing does

- **Nobody can read or write anything**, signed in or not (`firestore.closed.rules`), in every
  database the project has. New requests are refused within a minute; a screen that was already open
  can take up to ten.
- **The server refuses** every call from the app within ten seconds (`functions/src/closed.ts`). The
  nightly tidying and rewards wait, and catch up the night after it opens. What Google Play and the
  App Store send about purchases is still recorded.
- **The app** shows that it's closed, before signing in too, and opens by itself afterwards. What was
  refused in the meantime is sent again if the app was left open.

What it doesn't do:

- **Versions before 1.15.2** don't know about it. They can't read or write either, but only say that
  changes didn't save.
- **An entry added with no connection**, on a phone that first gets back online while it's closed, is
  refused and goes from that phone too.
- **The server in the US** (us-central1) doesn't know the switch. Until it's deleted, stop it with
  `npx firebase-tools functions:delete --region us-central1` and its functions' names.
- **The log** has each call to the server, not each entry an app read straight from the database.
  Those are only written down while Firestore's Data Access audit logs are switched on.

Don't deploy the rules while it's closed: `npx firebase-tools deploy` with `firestore` in `--only`, or
without `--only`, puts `firestore.rules` in force, which opens the database. `npm run deploy` (the
website and the web app) and `--only functions` (the server) don't touch them.

## Signing out

`sign-out` ends the sign-in on every phone and computer. A sign-in someone copied can still read for
up to an hour, unless Wall·ette is closed. So if that's the worry: close, sign everyone out, and wait
that hour before opening.

## By hand, if the tool can't run

- **The database:** Firebase console → Firestore Database → the database (`mumbai`, then `(default)`
  while it's there) → Rules: replace everything with `firestore.closed.rules`, Publish. To open again,
  the same with `firestore.rules`.
- **The app and the server:** in the same database, `config/message`: a field `closed`, a boolean,
  `true`. To open again, `false`, a minute after the rules.
- **Signing out** has no button there. One account can be disabled under Authentication.
