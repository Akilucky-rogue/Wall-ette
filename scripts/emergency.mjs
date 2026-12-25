#!/usr/bin/env node
/**
 * For the day members' data may be leaking. docs/DATA_LEAK.md has the whole
 * list, in order; each command here does one part of it, says what it did, and
 * asks before anything members notice. None of them deletes what members keep.
 *
 *   node scripts/emergency.mjs check      is everything ready, and is Wall·ette open? Changes nothing: try it now and then
 *   node scripts/emergency.mjs close      nobody can read or write anything; the app says it's closed for now
 *   node scripts/emergency.mjs people     who the members are, to a file on this computer
 *   node scripts/emergency.mjs sign-out   --all, or --to <who>
 *   node scripts/emergency.mjs tell       --file <message.txt>, with --all or --to <who>: shown in the app until tell --off
 *   node scripts/emergency.mjs seen       how many the message was shown to, and who is left
 *   node scripts/emergency.mjs open       puts firestore.rules back, and the app opens again
 *
 * <who>: email addresses or ids with commas between, or a file with one person
 * on each line, such as some of the lines of the file `people` makes.
 *
 * It needs only Node and gcloud, signed in as the project's owner, so it runs
 * in Google Cloud Shell from a copy of this repo. The files it makes hold
 * members' addresses: they go in the folder wallette-leak in your home folder,
 * never in the repo. scripts/check-emergency.mjs tries all of it on emulators.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [command, ...rest] = process.argv.slice(2);
const opt = name => { const i = rest.indexOf(`--${name}`); return i < 0 ? undefined : rest[i + 1]; };
const flag = name => rest.includes(`--${name}`);
const project = opt('project') ?? 'wall-e-7a113';
const folder = process.env.WALLETTE_NOTES || join(homedir(), 'wallette-leak');

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
/** The check's stand-in for Google; real runs have none. */
const standIn = process.env.WALLETTE_GOOGLE;
const google = service => (standIn ? `${standIn}/${service}/v1` : `https://${service}.googleapis.com/v1`);
const FIRESTORE = `${emulator ? `http://${emulator}/v1` : google('firestore')}/projects/${project}/databases`;
const ACCOUNTS = `${emulator ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1` : google('identitytoolkit')}/projects/${project}/accounts`;
const RULES = google('firebaserules');
/** The database the app and the server use (functions/src/place.ts). */
const DATABASE = 'mumbai';

const say = (line = '') => console.log(line);
const read = file => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n');
const CLOSED = read('firestore.closed.rules');
const pause = ms => new Promise(done => setTimeout(done, ms));
const members = n => `${n} member${n === 1 ? '' : 's'}`;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const clock = at => `${new Date(at).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })} IST`;

/** What stops a command, in words for the owner. */
class Stop extends Error {}

// ── Asking Google ────────────────────────────────────────────────────────────

let token = null;
function signedIn() {
  if (emulator) return 'owner';
  if (!token || Date.now() - token.at > 30 * 60_000) {
    try {
      const value = execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      token = { value, at: Date.now() };
    } catch {
      throw new Stop('gcloud is not signed in here. Run this in Google Cloud Shell, or run: gcloud auth login');
    }
  }
  return token.value;
}

/** Asks; null for "not found". Busy or briefly unreachable, it asks again. */
async function ask(method, url, body) {
  for (let attempt = 1; ; attempt++) {
    let problem;
    try {
      const res = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${signedIn()}`, 'Content-Type': 'application/json', 'x-goog-user-project': project },
        body: body && JSON.stringify(body),
      });
      const text = await res.text();
      if (res.ok) return text ? JSON.parse(text) : {};
      if (res.status === 404) return null;
      let why = text.replace(/\s+/g, ' ').slice(0, 300);
      try { why = JSON.parse(text).error.message ?? why; } catch { /* not in Google's usual form */ }
      problem = `${new URL(url).host} answered ${res.status}: ${why}`;
      if (res.status !== 429 && res.status < 500) throw new Stop(problem);
    } catch (e) {
      if (e instanceof Stop || attempt === 4) throw e;
      problem ??= e.message;
    }
    if (attempt === 4) throw new Error(problem);
    await pause(1000 * 2 ** attempt);
  }
}

// ── Documents ────────────────────────────────────────────────────────────────

const toRest = v => (v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : v instanceof Date ? { timestampValue: v.toISOString() }
  : typeof v === 'string' ? { stringValue: v } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toRest(x)])) } });
const fromRest = v => ('mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, fromRest(x)])) : 'nullValue' in v ? null : Object.values(v)[0]);
const documents = `${FIRESTORE}/${DATABASE}/documents`;
const MESSAGE = 'config/message';

/** Sets these fields of a document and leaves its others; `undefined` takes one out. False when it isn't there and `exists` is asked. */
async function write(path, fields, exists = false) {
  const mask = Object.keys(fields).map(f => `updateMask.fieldPaths=${f}`).join('&');
  const kept = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
  return (await ask('PATCH', `${documents}/${path}?${mask}${exists ? '&currentDocument.exists=true' : ''}`, { fields: toRest(kept).mapValue.fields })) !== null;
}
async function get(path) {
  const d = await ask('GET', `${documents}/${path}`);
  return d ? fromRest({ mapValue: { fields: d.fields ?? {} } }) : {};
}
/** Each member's own message and which ones they've been shown, by their id. */
async function records() {
  const all = new Map();
  for (let last; ;) {
    const page = (await ask('POST', `${documents}:runQuery`, {
      structuredQuery: {
        from: [{ collectionId: 'users' }], select: { fields: [{ fieldPath: 'message' }, { fieldPath: 'messageSeen' }] },
        orderBy: [{ field: { fieldPath: '__name__' } }], limit: 500,
        ...(last && { startAt: { values: [{ referenceValue: last }], before: false } }),
      },
    })).flatMap(r => (r.document ? [r.document] : []));
    for (const d of page) all.set(d.name.split('/').pop(), fromRest({ mapValue: { fields: d.fields ?? {} } }));
    if (page.length < 500) return all;
    last = page.at(-1).name;
  }
}

// ── Rules ────────────────────────────────────────────────────────────────────

const named = db => (db === '(default)' ? 'cloud.firestore' : `cloud.firestore/${db}`);
const files = text => ({ files: [{ name: 'firestore.rules', content: text }] });
/** Every database the project has: until the one in the US is deleted, that one too. */
async function databases() {
  if (emulator) return [DATABASE];
  return (await ask('GET', FIRESTORE)).databases.map(d => d.name.split('/').pop());
}
async function textOf(ruleset) {
  const set = await ask('GET', `${RULES}/${ruleset}`);
  return (set?.source?.files ?? []).map(f => f.content).join('\n').replace(/\r\n/g, '\n');
}
/** The rules in force: their name and text. The emulator doesn't say, so there it's tried as a member would. */
async function inForce(db) {
  if (emulator) {
    const part = x => Buffer.from(JSON.stringify(x)).toString('base64url');
    const someone = `${part({ alg: 'none' })}.${part({ sub: 'someone', user_id: 'someone', aud: project, iss: `https://securetoken.google.com/${project}`, iat: 1, exp: 9e9 })}.`;
    const res = await fetch(`${FIRESTORE}/${db}/documents/users/someone`, { headers: { Authorization: `Bearer ${someone}` } });
    return { ruleset: null, text: res.status === 403 ? CLOSED : read('firestore.rules') };
  }
  const release = await ask('GET', `${RULES}/projects/${project}/releases/${named(db)}`);
  return release ? { ruleset: release.rulesetName, text: await textOf(release.rulesetName) } : null;
}
async function putInForce(db, ruleset) {
  const name = `projects/${project}/releases/${named(db)}`;
  if (!(await ask('PATCH', `${RULES}/${name}`, { release: { name, rulesetName: ruleset } }))) {
    await ask('POST', `${RULES}/projects/${project}/releases`, { name, rulesetName: ruleset });
  }
}
async function publish(db, text) {
  if (emulator) { await ask('PUT', `http://${emulator}/emulator/v1/projects/${project}/databases/${db}:securityRules`, { rules: files(text) }); return; }
  await putInForce(db, (await ask('POST', `${RULES}/projects/${project}/rulesets`, { source: files(text) })).name);
}
const consoleOf = (db, part) => `https://console.firebase.google.com/project/${project}/firestore/databases/${db === '(default)' ? '-default-' : db}/${part}`;

// ── Members ──────────────────────────────────────────────────────────────────

/** Everyone with an account: id, email, when they joined and last signed in. Passwords' hashes come with them and go no further. */
async function everyone() {
  const all = [];
  for (let next = ''; ;) {
    const page = await ask('GET', `${ACCOUNTS}:batchGet?maxResults=1000${next && `&nextPageToken=${encodeURIComponent(next)}`}`);
    for (const u of page.users ?? []) all.push({ id: u.localId, email: u.email ?? '', joined: Number(u.createdAt ?? 0), last: Number(u.lastLoginAt ?? 0) });
    next = page.nextPageToken ?? '';
    if (!next || !page.users?.length) return all;
  }
}
const cells = line => line.split(',').map(c => c.trim().replace(/^"|"$/g, '')).filter(Boolean);
/** The people --all or --to means. Anyone it doesn't know stops the command before it does anything. */
async function chosen(all) {
  if (flag('all')) return all;
  const to = opt('to');
  if (!to) throw new Stop('Say who: --all, or --to followed by email addresses, ids or a file with one person on each line.');
  const known = new Map(all.flatMap(p => [[p.id, p], [p.email.toLowerCase(), p]]).filter(([k]) => k));
  // From a file, any of a line's cells may say who; typed, each one is someone.
  const lines = existsSync(to) ? readFileSync(to, 'utf8').split(/\r?\n/).map(cells).filter(c => c.length && c[0] !== 'id') : cells(to).map(c => [c]);
  const found = new Set(), unknown = [];
  for (const line of lines) {
    const person = line.map(c => known.get(c) ?? known.get(c.toLowerCase())).find(Boolean);
    if (person) found.add(person); else unknown.push(line.join(', '));
  }
  if (unknown.length) throw new Stop(`Not a member, so nothing was done:\n  ${unknown.join('\n  ')}`);
  if (!found.size) throw new Stop('Nobody is named there, so nothing was done.');
  return [...found];
}

// ── Files, and typing ────────────────────────────────────────────────────────

function keep(name, text) {
  const file = resolve(name.includes('/') || name.includes('\\') ? name : join(folder, name));
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, text, { mode: 0o600 });
  return file;
}
/** Safe in a spreadsheet: nothing in it runs as a formula. */
const cell = v => { const s = /^[=+\-@\t]/.test(v) ? `'${v}` : v; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const table = people => `id,email,joined,last sign-in\n${people.map(p => [p.id, cell(p.email), ...[p.joined, p.last].map(t => (t ? new Date(t).toISOString() : ''))].join(',')).join('\n')}\n`;
const notesFile = () => join(folder, `rules-${project}.json`);
const notes = () => { try { return JSON.parse(readFileSync(notesFile(), 'utf8')); } catch { return {}; } };

async function typed(word) {
  process.stdout.write(`\nType ${word} to go on, or anything else to stop: `);
  for await (const line of createInterface({ input: process.stdin })) {
    if (line.trim() === word) { say(); return; }
    break;
  }
  throw new Stop('\nStopped: nothing was changed.');
}

// ── The commands ─────────────────────────────────────────────────────────────

const commands = {
  async check() {
    say(`Wall·ette (${project}), ${clock(Date.now())}`);
    const ours = read('firestore.rules');
    for (const db of await databases()) {
      const now = await inForce(db);
      say(`  database ${db}: ${!now ? 'no rules in force, so nobody gets in' : now.text === CLOSED ? 'closed to everyone'
        : `open, with ${now.text === ours ? "this folder's firestore.rules" : "rules other than this folder's firestore.rules"}`}`);
    }
    const message = await get(MESSAGE);
    say(`  server: ${message.closed ? 'closed, it refuses every call' : 'open'}`);
    say(`  message in the app: ${message.id ? `“${message.title}”, since ${clock(message.at)}` : 'none for everyone'}`);
    if (!emulator) {
      const { issues = [] } = await ask('POST', `${RULES}/projects/${project}:test`, { source: files(CLOSED) });
      if (issues.length) throw new Stop(`Google finds a mistake in firestore.closed.rules: ${issues.map(i => i.description).join('; ')}`);
      say('  the closing rules: Google accepts them');
    }
    say(`  ${members((await everyone()).length)} can be reached`);
  },

  async close() {
    say(`This closes Wall·ette (${project}) to everyone, members too: nobody can read or write anything, and the app says it's closed for now. Nothing is deleted, and \`open\` undoes it.`);
    await typed('CLOSE');
    const problems = [];
    const step = async (what, act) => { try { await act(); say(`  done: ${what}`); } catch (e) { problems.push(what); say(`  NOT DONE: ${what}. ${e.message}`); } };
    // The app hears this first, and stops by itself before the rules turn it away.
    await step('the app says it’s closed, and the server refuses every call', () => write(MESSAGE, { closed: true, id: undefined, title: undefined, text: undefined, at: undefined }));
    const all = await databases().catch(() => [DATABASE, '(default)']);
    for (const db of all) {
      await step(`the database ${db} refuses everyone`, async () => {
        const now = await inForce(db).catch(() => null);
        if (now?.ruleset && now.text !== CLOSED) keep(notesFile(), JSON.stringify({ ...notes(), [db]: now.ruleset }));
        await publish(db, CLOSED);
      });
    }
    if (problems.length) {
      say(`\nDo what's not done by hand, now:`);
      for (const db of all) say(`  ${consoleOf(db, 'rules')}\n    Put the whole text of firestore.closed.rules there, and Publish.`);
      say(`  ${consoleOf(DATABASE, 'data/~2Fconfig~2Fmessage')}\n    In config, message: the field \`closed\`, a boolean, true.`);
      process.exitCode = 1;
      return;
    }
    mkdirSync(folder, { recursive: true, mode: 0o700 }); // for the log below
    const month = new Date(Date.now() - 30 * 86_400_000).toISOString();
    say(`
Closed, ${clock(Date.now())}. New requests are refused within a minute; a screen that was already open can take up to ten.
Next, in this order (docs/DATA_LEAK.md):
  1. Save what the server wrote down, before it's gone:
     gcloud logging read 'timestamp>="${month}"' --project ${project} --format json > ${join(folder, `log-${today()}.json`)}
  2. If someone may have members' sign-ins: node scripts/emergency.mjs sign-out --all
  3. List who the members are, and who of them it's about: node scripts/emergency.mjs people
  4. Tell them, by email and in the app: node scripts/emergency.mjs tell --file message.txt --to <who>
  5. Once the hole is closed, and someone else has looked at the fix: node scripts/emergency.mjs open`);
  },

  async people() {
    const all = await everyone();
    const file = keep(opt('out') ?? `people-${today()}.csv`, table(all));
    say(`${members(all.length)}, in ${file}\nIt holds their addresses: keep it to yourself, and delete it when this is over.`);
  },

  async 'sign-out'() {
    const who = await chosen(await everyone());
    say(`This signs ${members(who.length)} out of Wall·ette, on every phone and computer. They sign in again as they always do; nothing they keep changes.`);
    await typed('SIGN OUT');
    const validSince = Math.floor(Date.now() / 1000);
    const missed = [];
    for (let i = 0; i < who.length; i += 20) {
      await Promise.all(who.slice(i, i + 20).map(p => ask('POST', `${ACCOUNTS}:update`, { localId: p.id, validSince: String(validSince) }).catch(e => { missed.push(`${p.id}: ${e.message}`); })));
    }
    say(`Signed out: ${members(who.length - missed.length)}.`);
    if (missed.length) throw new Stop(`Not signed out, so run it again for them:\n  ${missed.join('\n  ')}`);
    say('A sign-in someone copied can go on reading for up to an hour after this, unless Wall·ette is closed. So with Wall·ette closed, wait that hour before you open it.');
  },

  async tell() {
    if (flag('off')) {
      await write(MESSAGE, { id: undefined, title: undefined, text: undefined, at: undefined });
      const told = [...await records()].filter(([, r]) => r.message);
      for (const [uid] of told) await write(`users/${uid}`, { message: undefined }, true);
      say(`The message is off for everyone${told.length ? `, and for the ${members(told.length)} who had their own` : ''}.`);
      return;
    }
    if (!opt('file')) throw new Stop('Say what: --file followed by a text file, with the title on its first line and the message under it.');
    const [first, ...lines] = readFileSync(opt('file'), 'utf8').replace(/\r\n/g, '\n').trim().split('\n');
    const title = first.trim(), text = lines.join('\n').trim();
    if (!title || title.length > 80 || !text) throw new Stop('The file needs a short title on its first line (80 letters at most), and the message under it.');
    const who = await chosen(await everyone());
    say(`${title}\n\n${text}\n`);
    say(flag('all')
      ? `The app shows this to all ${members(who.length)}, once each. Anyone could read it, so it mustn't name anybody.`
      : `The app shows this to ${members(who.length)}, once each, the next time they open it. Only they can read it.`);
    await typed('TELL');
    const at = new Date();
    const message = { id: `m${at.toISOString().replace(/\D/g, '')}`, title, text, at };
    if (flag('all')) await write(MESSAGE, message);
    const missed = [];
    if (!flag('all')) for (const p of who) if (!(await write(`users/${p.id}`, { message }, true))) missed.push(p);
    say(`Told: ${members(who.length - missed.length)}. See who has been shown it: node scripts/emergency.mjs seen`);
    if (missed.length) say(`These never opened their wallet, so write to them by email:\n  ${missed.map(p => p.email || p.id).join('\n  ')}`);
  },

  async seen() {
    const [all, theirs, forAll] = [await everyone(), await records(), await get(MESSAGE)];
    const own = all.filter(p => theirs.get(p.id)?.message);
    const left = new Set();
    const count = (title, who, id) => {
      const waiting = who.filter(p => !theirs.get(p.id)?.messageSeen?.[id(p)]);
      waiting.forEach(p => left.add(p));
      say(`“${title}”: shown to ${who.length - waiting.length} of ${who.length}.`);
    };
    if (forAll.id) count(forAll.title, all.filter(p => p.joined < Date.parse(forAll.at)), () => forAll.id);
    for (const title of new Set(own.map(p => theirs.get(p.id).message.title))) {
      count(title, own.filter(p => theirs.get(p.id).message.title === title), p => theirs.get(p.id).message.id);
    }
    if (!forAll.id && !own.length) { say('There is no message in the app now.'); return; }
    if (!left.size) return;
    const file = keep(`not-shown-${today()}.csv`, table([...left]));
    say(`Not shown yet: ${[...left].slice(0, 20).map(p => p.email || p.id).join(', ')}${left.size > 20 ? ` and ${left.size - 20} more` : ''}.\nAll of them are in ${file}`);
  },

  async open() {
    const ours = read('firestore.rules');
    const before = notes();
    const same = before[DATABASE] && (await textOf(before[DATABASE])) === ours;
    say(`This opens Wall·ette (${project}) again, with this folder's firestore.rules.`);
    if (same) say("They're the same rules as before it was closed. If the hole was in them, stop here and correct them first.");
    const { id, title } = await get(MESSAGE);
    if (id) say(`Everyone who had joined will then be shown “${title}”. If that was only for while it's closed, stop here and run tell again, or tell --off.`);
    await typed('OPEN');
    await publish(DATABASE, ours);
    say(`  done: the database ${DATABASE} has this folder's rules`);
    for (const db of (await databases()).filter(d => d !== DATABASE)) {
      if (before[db]) { await putInForce(db, before[db]); say(`  done: the database ${db} has the rules it had before`); }
      else say(`  left closed: the database ${db}. This computer doesn't know which rules it had.`);
    }
    if (!emulator && !standIn) {
      say('  waiting a minute, so the rules have reached everyone before the app opens');
      await pause(60_000);
    }
    await write(MESSAGE, { closed: false });
    say('  done: the server answers again, and the app opens by itself');
  },
};

try {
  if (!commands[command]) throw new Stop(`Say what to do: ${Object.keys(commands).join(', ')}. The list, in order, is in docs/DATA_LEAK.md.`);
  await commands[command]();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
