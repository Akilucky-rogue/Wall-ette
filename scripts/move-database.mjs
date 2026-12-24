#!/usr/bin/env node
/**
 * Copies Wall·ette's database to Google's Mumbai region (1.15.2). A Firestore
 * database can't change place, so there's a second one, `mumbai`, and this
 * brings every document over from the first, which Firebase calls (default),
 * in the US. It only ever reads that one, so it stays as the way back.
 *
 *   node scripts/move-database.mjs copy       brings what's new or changed
 *   node scripts/move-database.mjs copy --every 60
 *                                             …again every minute, until Ctrl+C
 *   node scripts/move-database.mjs compare    changes nothing: what differs
 *
 * Run it as often as needed, while people move to the new version: it brings
 * what the old version still saves there, and never undoes what the new one
 * did in Mumbai. A document changed on both sides since the last copy is left
 * as Mumbai has it, and named.
 *
 * It needs nothing installed but Node, and gcloud signed in as the project's
 * owner: Google Cloud Shell has both. It prints counts and the names of
 * documents, never what's in them. Its notes of what it copied (names and
 * times only) are in ~/.wallette, so keep to one computer.
 *
 * scripts/check-move-database.mjs proves it on the emulator.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FROM = '(default)';
const TO = 'mumbai';
const PLACE = 'asia-south1';
const PROJECT = 'wall-e-7a113';

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const API = emulator ? `http://${emulator}/v1` : 'https://firestore.googleapis.com/v1';
const PAGE = 100;
const WRITES = 200;
const BYTES = 4 * 1024 * 1024;

// ── Talking to Firestore ─────────────────────────────────────────────────────

let token = null;
function signedIn() {
  if (emulator) return 'owner';
  if (!token || Date.now() - token.at > 30 * 60_000) {
    try {
      const value = execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      token = { value, at: Date.now() };
    } catch {
      throw new Error('gcloud is not signed in here. Run this in Google Cloud Shell, or run: gcloud auth login');
    }
  }
  return token.value;
}

/** Asks Firestore; null for "not found". Busy or briefly unreachable, it asks again. */
async function ask(url, body, project = PROJECT) {
  for (let attempt = 1; ; attempt++) {
    let problem;
    try {
      const res = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${signedIn()}`, 'Content-Type': 'application/json', 'x-goog-user-project': project },
        body: body && JSON.stringify(body),
      });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
      if (res.status === 401) throw Object.assign(new Error("gcloud's sign-in has run out. Run: gcloud auth login"), { final: true });
      problem = `Firestore answered ${res.status}: ${(await res.text()).replace(/\s+/g, ' ').slice(0, 300)}`;
      if (res.status !== 429 && res.status < 500) throw Object.assign(new Error(problem), { final: true });
    } catch (e) {
      if (e.final || attempt === 4) throw e;
      problem = e.message;
    }
    if (attempt === 4) throw new Error(problem);
    await new Promise(r => setTimeout(r, 1000 * 2 ** attempt));
  }
}

const documentsOf = (project, db) => `projects/${project}/databases/${db}/documents`;

/** Every document in a database, by its path: in subcollections too, and under parents that don't exist. */
async function readAll(project, db) {
  const top = documentsOf(project, db);
  const links = linksIn(`${top}/`, `${documentsOf(project, TO)}/`);
  const all = new Map();
  let last = null;
  for (;;) {
    const page = await ask(`${API}/${top}:runQuery`, {
      structuredQuery: {
        from: [{ allDescendants: true }],
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        limit: PAGE,
        ...(last && { startAt: { values: [{ referenceValue: last }], before: false } }),
      },
    }, project);
    const docs = (page ?? []).flatMap(r => (r.document ? [r.document] : []));
    for (const d of docs) all.set(d.name.slice(top.length + 1), { fields: JSON.parse(JSON.stringify(d.fields ?? {}, links)), at: d.updateTime });
    if (docs.length < PAGE) return all;
    last = docs[docs.length - 1].name;
  }
}

/** A link to a document names its database. As it's read, one to the old database becomes one to Mumbai. */
const linksIn = (from, to) => function links(key, value) {
  return key === 'referenceValue' && typeof value === 'string' ? value.replace(from, to) : value;
};

/** Written by both versions each time the app opens, so on their own they aren't a difference. */
const EACH_START = ['lastLogin', 'platform'];
/** A document as one text to compare, however its maps are ordered. */
function asText(path, { fields }) {
  const kept = /^users\/[^/]+$/.test(path) ? Object.fromEntries(Object.entries(fields).filter(([k]) => !EACH_START.includes(k))) : fields;
  return JSON.stringify(kept, (_, x) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
}

// ── What to do with each document ────────────────────────────────────────────

/**
 * `notes` say, for each document copied, when each side last changed then. So a
 * side that has changed since shows, and only an old side that has, with
 * Mumbai's as it was left, is copied again.
 */
function plan(old, there, notes) {
  const todo = { create: [], update: [], remove: [], same: [], newerThere: [], clash: [] };
  for (const path of [...new Set([...old.keys(), ...there.keys()])].sort()) {
    const o = old.get(path), n = there.get(path), note = notes[path];
    if (o && n && asText(path, o) === asText(path, n)) todo.same.push(path);
    else if (!note) todo[o && n ? 'clash' : o ? 'create' : 'newerThere'].push(path);
    else {
      const oldChanged = o?.at !== note[0], thereChanged = n?.at !== note[1];
      if (oldChanged && thereChanged) todo[o || n ? 'clash' : 'same'].push(path);
      else if (thereChanged) todo.newerThere.push(path);
      else todo[o ? 'update' : 'remove'].push(path);
    }
  }
  return todo;
}

const notesFile = project => join(homedir(), '.wallette', `move-${project}.json`);
const readNotes = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } };
function saveNotes(file, notes) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, JSON.stringify(notes));
  renameSync(`${file}.new`, file);
}

/** users/a1B2…/months/2026-12: enough to find it, without a whole account id. */
export const shortened = path => path.replace(/[A-Za-z0-9]{28}/g, id => `${id.slice(0, 4)}…`);

// ── The two commands ─────────────────────────────────────────────────────────

/** Whether the new database is where it should be. Null when it is; else what to do first. */
export async function ready(asking = url => ask(url), project = PROJECT) {
  const database = await asking(`${API}/projects/${project}/databases/${TO}`);
  if (!database) {
    return `The database "${TO}" isn't there yet. Create it first:\n  gcloud firestore databases create --database=${TO} --location=${PLACE} --type=firestore-native --delete-protection --project=${project}`;
  }
  if (database.locationId !== PLACE) return `The database "${TO}" is in ${database.locationId}, not in Mumbai (${PLACE}). Don't copy into it.`;
  const entries = await asking(`${API}/projects/${project}/databases/${TO}/collectionGroups/months/fields/entries`);
  if (entries?.indexConfig?.indexes?.length || entries?.indexConfig?.usesAncestorConfig) {
    return 'Its rules and index settings are not there yet. On the PC: npx firebase-tools deploy --only firestore --project ' + project;
  }
  return null;
}

async function look(project, file) {
  const [old, there] = await Promise.all([readAll(project, FROM), readAll(project, TO)]);
  const notes = readNotes(file);
  const todo = plan(old, there, notes);
  for (const path of todo.same) if (old.has(path)) notes[path] = [old.get(path).at, there.get(path).at]; else delete notes[path];
  return { old, there, notes, todo };
}
const result = (todo, copied, removed) => ({ copied, removed, same: todo.same.length, newerThere: todo.newerThere.length, clash: todo.clash });

function sayClashes(say, clash, known) {
  if (!clash.length || clash.join() === known?.join()) return;
  say(`\n${clash.length} may have changed on both sides since the last copy. Left as Mumbai has ${clash.length === 1 ? 'it' : 'them'}:`);
  for (const path of clash.slice(0, 40)) say(`  ${shortened(path)}`);
  if (clash.length > 40) say(`  …and ${clash.length - 40} more`);
}

export async function compare({ project = PROJECT, notes: file = notesFile(project), say = console.log } = {}) {
  const { old, there, todo } = await look(project, file);
  const waiting = todo.create.length + todo.update.length + todo.remove.length;
  say(`Old database (US): ${old.size} documents. Mumbai: ${there.size}.`);
  say(`The same on both: ${todo.same.length}. Still to copy: ${waiting}. Changed only in Mumbai since: ${todo.newerThere.length}. Maybe changed on both: ${todo.clash.length}.`);
  sayClashes(say, todo.clash);
  return { ...result(todo, 0, 0), waiting };
}

/** `known`: the documents the last run named, so running every minute doesn't name them again. */
export async function copy({ project = PROJECT, notes: file = notesFile(project), say = console.log, known, beforeWriting } = {}) {
  const { old, there, notes, todo } = await look(project, file);
  await beforeWriting?.();
  // Each write says what Mumbai's side was when it was read, so one made there meanwhile stands.
  const name = path => `${documentsOf(project, TO)}/${path}`;
  const writes = [
    ...todo.create.map(path => ({ path, write: { update: { name: name(path), fields: old.get(path).fields }, currentDocument: { exists: false } } })),
    ...todo.update.map(path => ({ path, write: { update: { name: name(path), fields: old.get(path).fields }, currentDocument: { updateTime: there.get(path).at } } })),
    ...todo.remove.map(path => ({ path, write: { delete: name(path), currentDocument: { updateTime: there.get(path).at } } })),
  ];
  let copied = 0, removed = 0, bytes = 0, meanwhile = 0;
  for (let i = 0; i < writes.length;) {
    const batch = [];
    let size = 0;
    while (i < writes.length && batch.length < WRITES && (!batch.length || size < BYTES)) { size += JSON.stringify(writes[i].write).length; batch.push(writes[i++]); }
    const { writeResults = [], status = [] } = await ask(`${API}/projects/${project}/databases/${TO}/documents:batchWrite`, { writes: batch.map(w => w.write) }, project);
    batch.forEach(({ path, write }, k) => {
      const code = status[k]?.code ?? 0;
      // 5 not found, 6 already there, 9 changed since: someone was at it in Mumbai. The next run sees it.
      if ([5, 6, 9].includes(code)) { meanwhile++; return; }
      if (code) throw new Error(`Mumbai refused ${shortened(path)}: ${status[k].message}`);
      if (write.delete) { removed++; delete notes[path]; } else { copied++; notes[path] = [old.get(path).at, writeResults[k].updateTime]; }
    });
    bytes += size;
    saveNotes(file, notes);
  }
  saveNotes(file, notes);
  if (copied || removed) say(`Copied ${copied} documents (${(bytes / 1024 / 1024).toFixed(1)} MB)${removed ? `, removed ${removed} deleted in the old database` : ''}.`);
  else say('Nothing new to copy.');
  if (meanwhile) say(`${meanwhile} changed in Mumbai while this ran: left alone.`);
  sayClashes(say, todo.clash, known);
  return result(todo, copied, removed);
}

// ── Run by hand ──────────────────────────────────────────────────────────────
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  const opt = name => { const i = rest.indexOf(`--${name}`); return i < 0 ? undefined : rest[i + 1]; };
  const project = opt('project') ?? PROJECT;
  const every = Number(opt('every') ?? 0);
  try {
    if (!['copy', 'compare'].includes(command)) throw new Error('Say what to do: copy [--every <seconds>], or compare');
    const first = emulator ? null : await ready(url => ask(url, undefined, project), project);
    if (first) throw new Error(first);
    if (command === 'copy') {
      let known;
      do {
        if (every) process.stdout.write(`${new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}  `);
        known = (await copy({ project, known })).clash;
        if (every) await new Promise(r => setTimeout(r, every * 1000));
      } while (every);
    }
    await compare({ project });
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
