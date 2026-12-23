#!/usr/bin/env node
/**
 * Splitz kept live (services/hubStore.ts, listenHub), with a stand-in for
 * Firestore whose answers and refusals each case times itself:
 *   - a group made on this phone shows at once, offline too
 *   - the server refuses what's in a group it doesn't have yet; it's asked
 *     for again once the group is saved, or shortly after if the refusal
 *     comes late (24 Dec 2026: such a group stayed at ₹0 with no expenses
 *     until the app was opened again)
 *   - what the group showed meanwhile stays
 *   - a group that keeps refusing (you've left it) is asked a few times and
 *     then left alone, with no error, and never once it's off your list or
 *     Splitz is closed
 *   - any other failure is still an error
 *
 * The same, against the real rules on the emulator: check-hub-rules.mjs.
 *
 * Usage: node scripts/check-hub-live.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { mock } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-hub-live-'));
const bundle = join(tmp, 'hubStore.mjs');
await build({
  entryPoints: [join(root, 'services', 'hubStore.ts')], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  plugins: [{
    name: 'stand-in-firestore',
    setup(b) {
      b.onResolve({ filter: /^firebase\/firestore$/ }, () => ({ path: 'firestore', namespace: 'stand-in' }));
      b.onLoad({ filter: /.*/, namespace: 'stand-in' }, () => ({ contents: `
        export const collection = (_db, path) => ({ path });
        export const query = (c) => ({ path: c.path });
        export const where = () => null;
        export const onSnapshot = (ref, a, b, c) => {
          const [next, fail] = typeof a === 'function' ? [a, b] : [b, c];
          const l = { path: ref.path, next, fail, open: true };
          globalThis.__listeners.push(l);
          return () => { l.open = false; };
        };
        const unused = () => { throw new Error('not part of this check'); };
        export { unused as arrayRemove, unused as deleteDoc, unused as deleteField, unused as doc, unused as getDocs, unused as runTransaction, unused as setDoc, unused as writeBatch };
      ` }));
    },
  }],
});
globalThis.__listeners = [];
const { listenHub } = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// ── The stand-in's answers ───────────────────────────────────────────────────
const snap = (docs, { cached = false, pending = false } = {}) => {
  const list = docs.map(({ id, ...data }) => ({ id, data: () => data, metadata: { hasPendingWrites: pending, fromCache: cached } }));
  return { empty: list.length === 0, metadata: { fromCache: cached, hasPendingWrites: pending }, docs: list, forEach: f => list.forEach(f), docChanges: () => list };
};
const denied = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
const PARTS = ['members', 'items', 'repeats', 'nudges'];
const GROUP = { id: 'g1', name: 'Flat 4B', kind: 'group', createdBy: 'me', memberUids: ['me'], simplify: true, createdAt: '2026-12-24T03:00:00.000Z', updatedAt: '2026-12-24T03:00:00.000Z' };
const MEMBERS = [{ id: 'm1', name: 'Diya', uid: 'me', addedAt: '1' }, { id: 'm2', name: 'Asha', addedAt: '2' }];
const DINNER = { id: 'i1', kind: 'expense', title: 'Dinner', amount: 90000, date: '2026-12-24', paidBy: 'm1', owed: { m1: 45000, m2: 45000 } };

const start = () => {
  globalThis.__listeners.length = 0;
  const c = { state: null, stop: null };
  c.stop = listenHub({}, 'me', s => { c.state = s; });
  c.asked = part => globalThis.__listeners.filter(l => l.path === (part ? `hubGroups/g1/${part}` : 'hubGroups'));
  c.latest = part => c.asked(part).at(-1);
  c.list = (docs, how) => c.latest().next(snap(docs, how));
  c.counts = () => PARTS.map(p => c.asked(p).length);
  c.group = () => c.state.groups[0];
  return c;
};
mock.timers.enable({ apis: ['setTimeout'] });

// ── Made on this phone ───────────────────────────────────────────────────────
{
  const c = start();
  c.list([]); // the server: no groups yet
  c.list([GROUP], { pending: true }); // made here, not saved yet
  eq('made here: asked for at once', c.counts(), [1, 1, 1, 1]);
  c.latest('members').next(snap(MEMBERS, { cached: true, pending: true }));
  c.latest('items').next(snap([], { cached: true }));
  eq('…shown and ready before the server has it (offline)', [c.group().group.name, Object.keys(c.group().group.members).length, c.group().ready], ['Flat 4B', 2, true]);

  PARTS.forEach(p => c.latest(p).fail(denied));
  mock.timers.tick(60_000);
  eq('refused before it is saved: not asked again until it is', c.counts(), [1, 1, 1, 1]);
  eq('…what it showed stays', [Object.keys(c.group().group.members).length, c.state.error], [2, null]);

  c.list([GROUP]); // saved
  mock.timers.tick(0);
  eq('saved: everything refused is asked for again, at once', c.counts(), [2, 2, 2, 2]);
  c.latest('members').next(snap(MEMBERS));
  c.latest('items').next(snap([DINNER]));
  eq('…and an expense added since shows', [c.group().ready, c.group().items.map(i => i.title)], [true, ['Dinner']]);

  c.list([{ ...GROUP, updatedAt: '2026-12-24T03:05:00.000Z' }], { pending: true });
  c.list([{ ...GROUP, updatedAt: '2026-12-24T03:05:00.000Z' }]);
  mock.timers.tick(60_000);
  eq('…later changes to the group ask for nothing again', c.counts(), [2, 2, 2, 2]);
  c.stop();
}

// ── One refusal, or a late one ───────────────────────────────────────────────
{
  const c = start();
  c.list([GROUP], { pending: true });
  c.latest('members').next(snap(MEMBERS, { cached: true, pending: true }));
  c.list([GROUP]); // saved before the refusal comes
  c.latest('items').fail(denied);
  mock.timers.tick(0);
  eq('a late refusal: asked again at once, and only what was refused', c.counts(), [1, 2, 1, 1]);
  c.latest('items').next(snap([DINNER]));
  c.latest('members').next(snap(MEMBERS));
  eq('…and it comes live', [c.group().ready, c.group().items.length], [true, 1]);
  c.stop();
}

// ── A group that keeps refusing ──────────────────────────────────────────────
{
  const c = start();
  c.list([GROUP]);
  c.latest('members').next(snap(MEMBERS));
  c.latest('items').next(snap([DINNER]));
  for (let i = 0; i < 40; i++) { if (c.latest('items').open) c.latest('items').fail(denied); mock.timers.tick(60_000); }
  const asks = c.asked('items').length;
  eq('refused for good: asked a few times, then left alone', asks > 1 && asks <= 6, true);
  eq('…with no error', c.state.error, null);
  c.stop();
}
{
  const c = start();
  c.list([GROUP]);
  PARTS.forEach(p => c.latest(p).fail(denied));
  c.list([]); // you left it: off your list
  mock.timers.tick(60_000);
  eq('off your list: not asked for again', c.counts(), [1, 1, 1, 1]);
  eq('…and gone', c.state.groups.length, 0);
  c.stop();
}
{
  const c = start();
  c.list([GROUP]);
  PARTS.forEach(p => c.latest(p).fail(denied));
  c.stop();
  mock.timers.tick(60_000);
  eq('Splitz closed: not asked for again', c.counts(), [1, 1, 1, 1]);
}

// ── Other failures ───────────────────────────────────────────────────────────
{
  const c = start();
  c.list([GROUP]);
  c.latest('items').fail(Object.assign(new Error('The service is unavailable'), { code: 'unavailable' }));
  mock.timers.tick(60_000);
  eq('another failure is still an error', c.state.error, 'The service is unavailable');
  eq('…and isn\'t asked for again', c.counts(), [1, 1, 1, 1]);
  c.stop();
}

console.log(failures ? `\n${failures} of ${checks} live Splitz checks failed` : `\nAll ${checks} live Splitz checks passed`);
process.exit(failures ? 1 : 0);
