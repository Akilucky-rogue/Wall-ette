#!/usr/bin/env node
/**
 * What the owner does when members' data may be leaking (scripts/emergency.mjs,
 * docs/DATA_LEAK.md), tried on the Auth and Firestore emulators with made-up
 * members, by running the commands as he would:
 *   - check changes nothing, and says what's open
 *   - close does nothing until CLOSE is typed; then nobody can read or write
 *     anything, signed in or not, but the message the app shows; nothing is
 *     deleted; the server refuses everything the app can call, and its
 *     nightly tidying waits
 *   - people writes who the members are to a file only its owner can read,
 *     with no password in it
 *   - sign-out ends the sign-ins of the people named, or of everyone
 *   - tell puts a message in the app for everyone, or for the people named
 *     only; seen counts who it was shown to; off takes it back
 *   - open needs OPEN typed; then all of it works again
 *   - against a stand-in for Google itself: the requests that publish the rules
 *     are the ones Firebase's own tool sends, both databases are closed, the
 *     old one gets its own rules back, and when Google refuses, it says how to
 *     do it in the console and fails
 *
 * Usage (from the repo):
 *   npx firebase emulators:exec --only auth,firestore --project demo-wallette "node scripts/check-emergency.mjs"
 */
import { execSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const host = process.env.FIRESTORE_EMULATOR_HOST, authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!host || !authHost) {
  console.log('The Auth and Firestore emulators are not running: start this with firebase emulators:exec (see the top of the file).');
  process.exit(1);
}
const project = process.env.GCLOUD_PROJECT ||= 'demo-wallette';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-leak-'));

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a?.slice(0, 500)}, expected ${e?.slice(0, 500)}`); }
};
const ok = (label, passed, shown = '') => { checks++; if (!passed) { failures++; console.log(`  FAIL ${label}${shown ? `: ${String(shown).slice(0, 600)}` : ''}`); } };

/** Runs a command as the owner would, typing `typed`. */
const run = (args, { typed = '', env = {} } = {}) => new Promise(done => {
  const p = spawn(process.execPath, [join(root, 'scripts', 'emergency.mjs'), ...args], { cwd: tmp, env: { ...process.env, WALLETTE_NOTES: join(tmp, 'notes'), ...env } });
  let said = '';
  p.stdout.on('data', d => { said += d; });
  p.stderr.on('data', d => { said += d; });
  p.on('close', code => done({ code, said }));
  p.stdin.end(typed && `${typed}\n`);
});
const here = ['--project', project];

// ── The emulators, as their owner ────────────────────────────────────────────
const base = `http://${host}/v1/projects/${project}/databases/mumbai/documents`;
const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const toRest = v => (v === null ? { nullValue: null } : v instanceof Date ? { timestampValue: v.toISOString() } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) }
  : typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(toRest) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toRest(x)])) } });
const fromRest = v => ('mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, fromRest(x)])) : 'integerValue' in v ? Number(v.integerValue) : 'nullValue' in v ? null : Object.values(v)[0]);
const put = async (path, data) => { const r = await fetch(`${base}/${path}`, { method: 'PATCH', headers, body: JSON.stringify({ fields: toRest(data).mapValue.fields }) }); if (!r.ok) throw new Error(`put ${path}: ${r.status} ${await r.text()}`); };
const get = async path => { const r = await fetch(`${base}/${path}`, { headers }); return r.status === 404 ? null : fromRest({ mapValue: { fields: (await r.json()).fields ?? {} } }); };
const everything = async () => {
  const r = await fetch(`${base}:runQuery`, { method: 'POST', headers, body: JSON.stringify({ structuredQuery: { from: [{ allDescendants: true }] } }) });
  return (await r.json()).flatMap(x => (x.document ? [`${x.document.name.split('/documents/')[1]} ${JSON.stringify(x.document.fields ?? {})}`] : [])).sort();
};
const rules = async (file, db = 'mumbai') => { const r = await fetch(`http://${host}/emulator/v1/projects/${project}/databases/${db}:securityRules`, { method: 'PUT', headers, body: JSON.stringify({ rules: { files: [{ name: file, content: readFileSync(join(root, file), 'utf8') }] } }) }); if (!r.ok) throw new Error(await r.text()); };
const auth = async (what, body) => { const r = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/${what}`, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) }); return r.json(); };
await fetch(`http://${host}/emulator/v1/projects/${project}/databases/mumbai/documents`, { method: 'DELETE' });
await fetch(`http://${authHost}/emulator/v1/projects/${project}/accounts`, { method: 'DELETE' });
await rules('firestore.rules');

// ── Two members, and what they keep ──────────────────────────────────────────
const { initializeApp } = await import('firebase/app');
const A = await import('firebase/auth');
const F = await import('firebase/firestore');
F.setLogLevel('silent'); // the refusals below are on purpose
const [fsHost, fsPort] = host.split(':');
const person = async (name, email) => {
  const app = initializeApp({ projectId: project, apiKey: 'demo' }, name);
  const a = A.initializeAuth(app, { persistence: A.inMemoryPersistence }), db = F.initializeFirestore(app, {}, 'mumbai');
  A.connectAuthEmulator(a, `http://${authHost}`, { disableWarnings: true });
  F.connectFirestoreEmulator(db, fsHost, Number(fsPort));
  if (email) await A.createUserWithEmailAndPassword(a, email, 'Sample@Wallet2026');
  return { app, a, db, uid: a.currentUser?.uid, email, token: a.currentUser ? await a.currentUser.getIdToken() : null };
};
const diya = await person('diya', 'diya@example.com'), ravi = await person('ravi', 'ravi@example.com'), nobody = await person('nobody');
for (const p of [diya, ravi]) {
  await put(`users/${p.uid}`, { email: p.email, termsVersion: '2026-12-25' });
  await put(`users/${p.uid}/months/2026-12`, { entries: { e1: { id: 'e1', amount: 640, type: 'EXPENSE', category: 'Groceries', date: '2026-12-05', merchant: 'FRESHMART' } } });
}
await put('config/app', { plansLive: false });
await put('shareInvites/spent', { shareId: 'gone', createdBy: diya.uid, expiresAt: new Date(Date.now() - 864e5).toISOString() }); // the nightly tidying's to delete
const can = async p => { try { await p; return 'yes'; } catch (e) { return e?.code ?? String(e); } };
const wallet = p => can(F.getDocFromServer(F.doc(p.db, `users/${p.uid}/months/2026-12`)));
const save = p => can(F.setDoc(F.doc(p.db, `users/${p.uid}/settings/preferences`), { savingsGoal: 1 }, { merge: true }));
const message = p => can(F.getDocFromServer(F.doc(p.db, 'config/message')));

// ── Before anything ──────────────────────────────────────────────────────────
eq('open: members read and save their own', [await wallet(diya), await save(diya)], ['yes', 'yes']);
eq('open: the message can be read before signing in, and nothing else', [await message(nobody), await can(F.getDocFromServer(F.doc(nobody.db, 'config/app'))), await can(F.getDocFromServer(F.doc(nobody.db, `users/${diya.uid}`)))], ['yes', 'permission-denied', 'permission-denied']);
eq('the message is never written from the app', await can(F.setDoc(F.doc(diya.db, 'config/message'), { closed: true })), 'permission-denied');
const before = await everything();
{
  const r = await run(['check', ...here]);
  eq('check: works, and changes nothing', [r.code, await everything()], [0, before]);
  ok('check: says the database and the server are open, and how many members there are', /database.*open/i.test(r.said) && /server.*(on|open)/i.test(r.said) && /2 members/.test(r.said), r.said);
}

// ── The server, run directly ─────────────────────────────────────────────────
execSync('npx tsc -p functions', { cwd: root, stdio: 'inherit' });
const fns = await import(pathToFileURL(join(root, 'functions', 'lib', 'index.js')).href);
const call = async (name, data, who) => { try { return { ok: await fns[name].run({ data, auth: who && { uid: who.uid, token: {} } }) }; } catch (e) { return { code: e.code, message: e.message }; } };
const answers = async () => 'ok' in (await call('hubInvitePeek', { code: 'nonsense' }, diya));
const nextLook = () => new Promise(r => setTimeout(r, 10_100)); // it reads the switch at most every ten seconds
eq('open: the server answers', await answers(), true);

// ── Closing ──────────────────────────────────────────────────────────────────
{
  const r = await run(['close', ...here], { typed: 'yes' });
  eq('close: without CLOSE typed it does nothing', [r.code === 0, await wallet(diya), await everything()], [false, 'yes', before]);
}
{
  const r = await run(['close', ...here], { typed: 'CLOSE' });
  eq('close: works', r.code, 0);
  const next = r.said.split('Next, in this order')[1] ?? '';
  const at = ['gcloud logging read', 'mjs sign-out', 'mjs people', 'mjs tell', 'mjs open'].map(w => next.indexOf(w));
  eq('close: says what to do next, in order', at.every((x, i) => x > (at[i - 1] ?? 0)), true);
  eq('closed: members read and save nothing', [await wallet(diya), await save(diya), await wallet(ravi)], ['permission-denied', 'permission-denied', 'permission-denied']);
  eq('closed: their other records neither', [await can(F.getDocFromServer(F.doc(diya.db, `users/${diya.uid}`))), await can(F.getDocsFromServer(F.query(F.collection(diya.db, 'hubGroups'), F.where('memberUids', 'array-contains', diya.uid)))), await can(F.getDocFromServer(F.doc(diya.db, 'config/app')))], ['permission-denied', 'permission-denied', 'permission-denied']);
  eq('closed: the message can be read by anyone, and says so', [await message(diya), await message(nobody), (await get('config/message')).closed], ['yes', 'yes', true]);
  const now = await everything();
  eq('closed: nothing is deleted or changed', [now.filter(x => !x.startsWith('config/message ')), now.length], [before, before.length + 1]);
  await nextLook();
  const callables = Object.keys(fns).filter(name => fns[name]?.__endpoint?.callableTrigger);
  const codes = await Promise.all(callables.flatMap(name => [call(name, {}, diya), call(name, {}, null)]).map(async a => (await a).code));
  eq('closed: the server refuses everything the app can call, signed in or not', [callables.length > 20, [...new Set(codes)]], [true, ['unavailable']]);
  await fns.tidyShares.run({});
  eq('closed: the nightly tidying leaves everything as it is', (await everything()).filter(x => !x.startsWith('config/message ')), before);
  const c = await run(['check', ...here]);
  ok('closed: check says so', /database.*closed/i.test(c.said) && /server.*(off|stopped|closed)/i.test(c.said), c.said);
}

// ── Who the members are ──────────────────────────────────────────────────────
{
  const file = join(tmp, 'people.csv');
  const r = await run(['people', '--out', file, ...here]);
  const text = readFileSync(file, 'utf8');
  eq('people: each member on a line, under what the lines hold', [r.code, text.trim().split('\n').length, text.split('\n')[0]], [0, 3, 'id,email,joined,last sign-in']);
  ok('people: their ids and emails', [diya, ravi].every(p => text.includes(`${p.uid},${p.email},`)), text);
  ok('people: no password, in the file or on screen', !/hash|salt/i.test(text + r.said) && !/Sample@Wallet/.test(text + r.said));
  if (process.platform !== 'win32') eq('people: only its owner can read the file', (statSync(file).mode & 0o777).toString(8), '600');
  writeFileSync(join(tmp, 'affected.csv'), text.split('\n').filter(l => !l.includes('ravi@')).join('\n'));
}

// ── Signing people out ───────────────────────────────────────────────────────
{
  const since = async p => Number((await auth(`projects/${project}/accounts:lookup`, { localId: [p.uid] })).users[0].validSince);
  const works = async p => (await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: p.token }) })).ok;
  const was = [await since(diya), await since(ravi)];
  await new Promise(r => setTimeout(r, 1200));
  const none = await run(['sign-out', '--to', 'stranger@example.com', ...here], { typed: 'SIGN OUT' });
  eq('sign-out: someone unknown is named, and nobody is signed out', [none.code === 0, /stranger@example\.com/.test(none.said), await since(diya)], [false, true, was[0]]);
  const one = await run(['sign-out', '--to', join(tmp, 'affected.csv'), ...here], { typed: 'SIGN OUT' });
  eq('sign-out: the people in the file only', [one.code, (await since(diya)) > was[0], await since(ravi)], [0, true, was[1]]);
  eq('sign-out: the sign-in they had no longer works, the other one does', [await works(diya), await works(ravi)], [false, true]);
  const all = await run(['sign-out', '--all', ...here], { typed: 'SIGN OUT' });
  eq('sign-out: everyone', [all.code, (await since(ravi)) > was[1], await works(ravi)], [0, true, false]);
}

// ── Telling them ─────────────────────────────────────────────────────────────
{
  const file = join(tmp, 'message.txt');
  writeFileSync(file, 'Someone saw some members’ entries\n\nOn 3 January, a mistake let someone see entries that weren’t theirs.\n\nPlease be careful with calls that quote your entries.\n');
  const bad = await run(['tell', '--file', file, ...here], { typed: 'TELL' });
  eq('tell: it asks whom', [bad.code === 0, (await get('config/message')).id ?? null], [false, null]);
  const some = await run(['tell', '--file', file, '--to', 'diya@example.com', ...here], { typed: 'TELL' });
  const hers = (await get(`users/${diya.uid}`)).message;
  eq('tell: one person, in her own record', [some.code, hers.title, hers.text], [0, 'Someone saw some members’ entries', 'On 3 January, a mistake let someone see entries that weren’t theirs.\n\nPlease be careful with calls that quote your entries.']);
  eq('tell: the rest of her record stays, and nobody else is told', [(await get(`users/${diya.uid}`)).termsVersion, (await get(`users/${ravi.uid}`)).message ?? null, (await get('config/message')).id ?? null], ['2026-12-25', null, null]);
  const everyone = await run(['tell', '--file', file, '--all', ...here], { typed: 'TELL' });
  const m = await get('config/message');
  eq('tell: everyone, with Wall·ette still closed', [everyone.code, m.title, m.closed], [0, 'Someone saw some members’ entries', true]);
  await put(`users/${ravi.uid}`, { email: ravi.email, termsVersion: '2026-12-25', messageSeen: { [m.id]: new Date() } });
  const seen = await run(['seen', ...here]);
  ok('seen: how many it was shown to, and who hasn’t seen it', /1 of 2/.test(seen.said) && seen.said.includes('diya@example.com') && !seen.said.includes('ravi@example.com'), seen.said);
  const off = await run(['tell', '--off', ...here]);
  eq('tell --off: taken back for everyone, still closed', [off.code, (await get('config/message')).id ?? null, (await get('config/message')).closed, (await get(`users/${diya.uid}`)).message ?? null], [0, null, true, null]);
}

// ── Opening again ────────────────────────────────────────────────────────────
{
  writeFileSync(join(tmp, 'words.txt'), 'We are looking into a mistake\n\nWe will write here again before 20:00.\n');
  await run(['tell', '--file', join(tmp, 'words.txt'), '--all', ...here], { typed: 'TELL' });
  const no = await run(['open', ...here], { typed: '' });
  eq('open: without OPEN typed it stays closed', [no.code === 0, (await get('config/message')).closed], [false, true]);
  const r = await run(['open', ...here], { typed: 'OPEN' });
  eq('open: works', [r.code, (await get('config/message')).closed], [0, false]);
  ok('open: says which message everyone will then see, written while it was closed', r.said.includes('We are looking into a mistake') && /tell --off/.test(r.said), r.said);
  eq('…which stands', (await get('config/message')).title, 'We are looking into a mistake');
  const back = await person('diya-again'); await A.signInWithEmailAndPassword(back.a, 'diya@example.com', 'Sample@Wallet2026');
  eq('open: members read and save again', [await wallet({ db: back.db, uid: diya.uid }), await save({ db: back.db, uid: diya.uid })], ['yes', 'yes']);
  await nextLook();
  eq('open: the server answers again', await answers(), true);
  await fns.tidyShares.run({});
  eq('open: and the nightly tidying goes on', await get('shareInvites/spent'), null);
}

// ── Against a stand-in for Google ────────────────────────────────────────────
{
  const there = ['--project', 'demo-leak'];
  const OLD = 'projects/demo-leak/rulesets/old-us', NOW = 'projects/demo-leak/rulesets/now-mumbai';
  const texts = { [OLD]: 'the old rules', [NOW]: readFileSync(join(root, 'firestore.rules'), 'utf8') };
  const releases = { 'cloud.firestore': OLD, 'cloud.firestore/mumbai': NOW };
  let asked = [], refuse = false, made = 0;
  const google = createServer(async (q, r) => {
    let body = ''; for await (const c of q) body += c; body = body ? JSON.parse(body) : null;
    const url = decodeURIComponent(q.url);
    asked.push([q.method, url, body, q.headers.authorization, q.headers['x-goog-user-project']]);
    const say = (x, code = 200) => { r.statusCode = code; r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(x)); };
    if (/^\/firestore\/v1\/projects\/demo-leak\/databases$/.test(url)) return say({ databases: ['(default)', 'mumbai'].map(d => ({ name: `projects/demo-leak/databases/${d}` })) });
    if (url.startsWith('/firestore/')) return say({ name: 'x', fields: {} });
    if (url.startsWith('/identitytoolkit/')) return say({ users: [] });
    if (refuse && q.method !== 'GET' && !url.endsWith(':test')) return say({ error: { message: 'The caller does not have permission' } }, 403);
    if (url === '/firebaserules/v1/projects/demo-leak:test') return say({});
    if (url === '/firebaserules/v1/projects/demo-leak/rulesets' && q.method === 'POST') { const name = `projects/demo-leak/rulesets/new-${++made}`; texts[name] = body.source.files[0].content; return say({ name }); }
    const ruleset = /^\/firebaserules\/v1\/(projects\/demo-leak\/rulesets\/[\w-]+)$/.exec(url)?.[1];
    if (ruleset) return say({ name: ruleset, source: { files: [{ name: 'firestore.rules', content: texts[ruleset] }] } });
    const release = /^\/firebaserules\/v1\/projects\/demo-leak\/releases\/(.+)$/.exec(url)?.[1];
    if (release && q.method === 'PATCH') { releases[release] = body.release.rulesetName; return say(body.release); }
    if (release) return say({ name: `projects/demo-leak/releases/${release}`, rulesetName: releases[release] });
    return say({ error: { message: 'not here' } }, 404);
  });
  await new Promise(done => google.listen(0, '127.0.0.1', done));
  const bin = join(tmp, 'bin'); mkdirSync(bin);
  writeFileSync(join(bin, 'gcloud'), '#!/bin/sh\necho sample-token\n'); chmodSync(join(bin, 'gcloud'), 0o755);
  const env = { FIRESTORE_EMULATOR_HOST: '', FIREBASE_AUTH_EMULATOR_HOST: '', WALLETTE_GOOGLE: `http://127.0.0.1:${google.address().port}`, PATH: `${bin}${delimiter}${process.env.PATH}`, WALLETTE_NOTES: join(tmp, 'notes-google') };
  const closedText = readFileSync(join(root, 'firestore.closed.rules'), 'utf8');

  const c = await run(['check', ...there], { env });
  eq('Google: check only asks, and tries the closing rules without publishing them', [c.code, asked.filter(([m, u]) => m !== 'GET' && !u.endsWith(':test')).length, asked.some(([, u, b]) => u.endsWith(':test') && b.source.files[0].content === closedText)], [0, 0, true]);
  asked = [];
  const r = await run(['close', ...there], { typed: 'CLOSE', env });
  eq('Google: both databases get the closing rules', [r.code, texts[releases['cloud.firestore']] === closedText, texts[releases['cloud.firestore/mumbai']] === closedText], [0, true, true]);
  const patch = asked.find(([m, u]) => m === 'PATCH' && u.endsWith('/releases/cloud.firestore/mumbai'));
  eq('Google: as Firebase’s own tool asks for it, signed in as the owner', [patch?.[2], patch?.[3], patch?.[4]], [{ release: { name: 'projects/demo-leak/releases/cloud.firestore/mumbai', rulesetName: releases['cloud.firestore/mumbai'] } }, 'Bearer sample-token', 'demo-leak']);
  ok('Google: the switch the app and the server read is on', asked.some(([m, u, b]) => m === 'PATCH' && u.includes('/databases/mumbai/documents/config/message') && b.fields.closed.booleanValue === true));
  const o = await run(['open', ...there], { typed: 'OPEN', env });
  eq('Google: open puts back this folder’s rules in Mumbai, and the old database’s own', [o.code, texts[releases['cloud.firestore/mumbai']] === texts[NOW], releases['cloud.firestore']], [0, true, OLD]);
  ok('Google: and warns that they’re the ones in force before the leak', /same rules/i.test(o.said), o.said);
  refuse = true;
  const f = await run(['close', ...there], { typed: 'CLOSE', env });
  ok('Google: refused, it fails and says how to close it in the console', f.code !== 0 && /console\.firebase\.google\.com/.test(f.said) && /firestore\.closed\.rules/.test(f.said) && /does not have permission/.test(f.said), f.said);
  google.close();
}

for (const p of [diya, ravi, nobody]) await F.terminate(p.db);
rmSync(tmp, { recursive: true, force: true });
console.log(`${checks - failures} of ${checks} checks passed`);
process.exit(failures ? 1 : 0);
