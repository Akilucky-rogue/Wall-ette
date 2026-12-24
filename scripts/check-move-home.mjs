#!/usr/bin/env node
/**
 * The first start after the wallet moved to Mumbai (services/moveHome.ts, from
 * 1.15.2). Versions before kept this device's copy under another name, and may
 * have left changes in it the cloud never got: entries added offline, then the
 * app updated. Checks:
 *   - those changes are sent, oldest first, each as the old version wrote it
 *     but to the database in Mumbai, and each is forgotten once it's there
 *   - offline, or if the connection goes halfway, the rest wait for the next try
 *   - one the cloud refuses for good doesn't hold up the others
 *   - someone else's changes stay for them, and are never sent as another's
 *   - a phone waits until its wallet has arrived, so it's never shown empty;
 *     a wallet that isn't in Mumbai yet says so instead of starting afresh
 *   - the old copy goes only once all of it is done
 *   - once a phone has moved, a start asks nothing more
 *
 * The real thing (the cache an older version wrote, read in Chrome) is proved
 * outside the repo with the emulators.
 *
 * Usage: node scripts/check-move-home.mjs   (from the repo root)
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'node_modules', '.cache', 'check-move-home');
mkdirSync(outDir, { recursive: true });
const outfile = join(outDir, 'move.mjs');
await build({
  entryPoints: [join(root, 'services', 'moveHomeRules.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
});
const { bring, inMumbai, stillToMove } = await import(pathToFileURL(outfile).href);

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

const OLD = 'projects/p/databases/(default)/documents/', NEW = 'projects/p/databases/mumbai/documents/';
const DIYA = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4', RAVI = 'z9Y8x7W6v5U4t3S2r1Q0p9O8n7M6';
const entry = (uid, id) => ({
  update: { name: `${OLD}users/${uid}/months/2026-12`, fields: { entries: { mapValue: { fields: { [id]: { stringValue: id } } } } } },
  updateMask: { fieldPaths: [`entries.${id}`] },
});
const change = (batchId, userId, ...mutations) => ({ batchId, userId, mutations });

/** What an older version left on the device: null for nothing. */
const left = changes => {
  const o = { log: [], changes: async () => (changes === null ? null : changes.map(c => ({ ...c }))), sent: async id => { o.log.push(`sent ${id}`); changes = changes.filter(c => c.batchId !== id); }, drop: async () => { o.log.push('drop'); changes = null; }, now: () => changes };
  return o;
};
/** The cloud: `answers` says what each send gets (an error to throw, else it lands). */
const cloud = ({ here = true, answers = [], fill = null } = {}) => {
  const c = {
    log: [], got: [],
    here: async uid => { c.log.push('here'); if (here instanceof Error) throw here; return here; },
    send: async writes => { const a = answers.shift(); if (a) throw a; c.log.push('send'); c.got.push(writes); },
    fill: async () => { c.log.push('fill'); if (fill) throw fill; },
  };
  return c;
};
const refusal = code => Object.assign(new Error(code), { code });
const offline = new TypeError('Failed to fetch');

// ── A change, as it goes to Mumbai ───────────────────────────────────────────
const written = { ...entry(DIYA, 'e1'), updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: true } };
eq('a saved entry names the database in Mumbai, and is otherwise as it was written',
  inMumbai(written), { ...written, update: { ...written.update, name: `${NEW}users/${DIYA}/months/2026-12` } });
eq('so does a deleted document', inMumbai({ delete: `${OLD}hubGroups/g1/items/i1` }), { delete: `${NEW}hubGroups/g1/items/i1` });
eq('and one it only checks', inMumbai({ verify: `${OLD}users/${DIYA}` }), { verify: `${NEW}users/${DIYA}` });
eq('words inside an entry are left alone',
  inMumbai({ update: { name: `${OLD}users/x`, fields: { note: { stringValue: '/databases/(default)/documents/' } } } }).update.fields.note.stringValue, '/databases/(default)/documents/');

// ── Nothing left behind ──────────────────────────────────────────────────────
{
  const old = left(null), c = cloud();
  eq('a new phone, or one that moved: nothing to do, and nothing asked', [await bring(DIYA, old, c, true), c.log, old.log], ['nothing', [], []]);
}
{
  const old = left([]), c = cloud();
  eq('a phone with nothing waiting: its wallet arrives, then the old copy goes', [await bring(DIYA, old, c, true), c.log, old.log], ['moved', ['here', 'fill'], ['drop']]);
}
{
  const old = left([]), c = cloud();
  eq('on the web nothing has to arrive first', [await bring(DIYA, old, c, false), c.log, old.log], ['moved', ['here'], ['drop']]);
}

// ── Changes the cloud never got ──────────────────────────────────────────────
{
  const old = left([change(7, DIYA, entry(DIYA, 'late')), change(3, DIYA, entry(DIYA, 'early'), { delete: `${OLD}users/${DIYA}/months/2026-11` })]), c = cloud();
  eq('they are sent before the wallet is read', [await bring(DIYA, old, c, true), c.log, old.log], ['moved', ['here', 'send', 'send', 'fill'], ['sent 3', 'sent 7', 'drop']]);
  eq('oldest first, each whole, to Mumbai', c.got, [[inMumbai(entry(DIYA, 'early')), { delete: `${NEW}users/${DIYA}/months/2026-11` }], [inMumbai(entry(DIYA, 'late'))]]);
}
{
  const old = left([change(1, DIYA, entry(DIYA, 'a')), change(2, DIYA, entry(DIYA, 'b'))]);
  const c = cloud({ answers: [null, offline] });
  eq('the connection goes halfway: what got there is forgotten, the rest wait', [await bring(DIYA, old, c, true), old.log, old.now().map(x => x.batchId)], ['offline', ['sent 1'], [2]]);
  const again = cloud();
  eq('the next try sends only the rest', [await bring(DIYA, old, again, true), again.got.length, old.log], ['moved', 1, ['sent 1', 'sent 2', 'drop']]);
}
for (const code of ['PERMISSION_DENIED', 'NOT_FOUND', 'INVALID_ARGUMENT', 'FAILED_PRECONDITION', 'ALREADY_EXISTS', 'OUT_OF_RANGE']) {
  const old = left([change(1, DIYA, entry(DIYA, 'a')), change(2, DIYA, entry(DIYA, 'b'))]), c = cloud({ answers: [refusal(code)] });
  eq(`refused for good (${code}): dropped, as Firestore does, and the next one still goes`, [await bring(DIYA, old, c, true), c.got.length, old.log], ['moved', 1, ['sent 1', 'sent 2', 'drop']]);
}
for (const code of ['UNAUTHENTICATED', 'RESOURCE_EXHAUSTED', 'UNAVAILABLE', 'ABORTED', 'DEADLINE_EXCEEDED', 'INTERNAL', 'unknown']) {
  const old = left([change(1, DIYA, entry(DIYA, 'a'))]), c = cloud({ answers: [refusal(code)] });
  eq(`not now (${code}): it waits`, [await bring(DIYA, old, c, true), old.log], ['offline', []]);
}
{
  const old = left([change(1, RAVI, entry(RAVI, 'r')), change(2, DIYA, entry(DIYA, 'd'))]), c = cloud();
  eq("someone else's change stays for them, and Diya's goes", [await bring(DIYA, old, c, true), c.got, old.log], ['kept', [[inMumbai(entry(DIYA, 'd'))]], ['sent 2']]);
  eq('and goes when they sign in', [await bring(RAVI, old, cloud(), true), old.log], ['moved', ['sent 2', 'sent 1', 'drop']]);
}

// ── Not ready to open ────────────────────────────────────────────────────────
{
  const old = left([change(1, DIYA, entry(DIYA, 'a'))]), c = cloud({ here: offline });
  eq('offline: nothing is sent or dropped', [await bring(DIYA, old, c, true), c.log, old.log], ['offline', ['here'], []]);
}
{
  const old = left([change(1, DIYA, entry(DIYA, 'a'))]), c = cloud({ here: false });
  eq("the wallet isn't in Mumbai yet: it says so, and nothing is sent or dropped", [await bring(DIYA, old, c, true), c.log, old.log], ['on its way', ['here'], []]);
}
{
  const old = left([]), c = cloud({ fill: offline });
  eq('the wallet did not finish arriving: the old copy stays for the next try', [await bring(DIYA, old, c, true), old.log], ['offline', []]);
}
{
  const unreadable = { changes: async () => { throw new Error('no answer'); }, sent: async () => {}, drop: async () => { throw new Error('dropped'); } }, c = cloud();
  eq("an old copy that can't be read: the app opens, nothing is dropped", [await bring(DIYA, unreadable, c, true), c.log], ['unread', []]);
}

// ── When a start looks at all ────────────────────────────────────────────────
eq('a phone that has not moved looks', stillToMove({ phone: true, moved: null, keeping: 'own' }), true);
eq('once moved, it never looks again', stillToMove({ phone: true, moved: 'mumbai', keeping: 'own' }), false);
eq('a browser that still holds an earlier copy looks', stillToMove({ phone: false, moved: null, keeping: 'waiting' }), true);
eq('one that keeps nothing does not', stillToMove({ phone: false, moved: null, keeping: 'nothing' }), false);
eq("nor one that's their own: it was asked about after the earlier copy went", stillToMove({ phone: false, moved: null, keeping: 'own' }), false);

console.log(failures ? `\n${failures} of ${checks} checks failed` : `All ${checks} checks passed`);
process.exit(failures ? 1 : 0);
