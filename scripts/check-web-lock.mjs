#!/usr/bin/env node
/**
 * The 15-minute lock (services/webLock.ts, App.tsx). On the web it lived in
 * the page's memory, so a refresh opened it again, and a laptop that had slept
 * all night started its 15 minutes over at the first touch (24 Dec 2026).
 * Checks that:
 *   - the lock is kept where the sign-in is, so a refresh stays locked, and on
 *     their own computer a new tab does too
 *   - unlocking, signing in or signing out forgets it, on the website too: a
 *     person who forgot their password at the lock signs in there with the new
 *     one, and isn't asked again
 *   - 15 minutes untouched locks, by the clock on the web; a phone app's own
 *     rules for time away stay as they were (scripts/check-lock-after.mjs)
 *   - so does a page the browser dropped before its time was up (phones do),
 *     on a computer that isn't theirs; their own opens the app again unlocked
 *   - a tab in use undoes what another tab left idle locked
 *   - App.tsx starts from it, keeps it and watches with it
 *
 * Usage: node scripts/check-web-lock.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-lock-'));
const load = async (file, name) => {
  const out = join(tmp, `${name}.mjs`);
  await build({ entryPoints: [join(root, file)], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
  return import(pathToFileURL(out).href);
};
const L = await load('services/webLock.ts', 'lock');
const B = await load('services/browserCopies.ts', 'copies');
const C = await load('services/thisComputer.ts', 'computer');
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const store = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, all: () => Object.fromEntries([...m].sort()) };
};
const no = () => { throw new Error('blocked'); };
const blocked = { getItem: no, setItem: no, removeItem: no, key: no, get length() { return no(); } };
const DIYA = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4', RAVI = 'z9Y8x7W6v5U4t3S2r1Q0p9O8n7M6';
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

// ── Kept past the page ───────────────────────────────────────────────────────
{
  const s = store({ [`transactions_${DIYA}`]: '[1]', walletThemeMode: 'sage' });
  eq('a page that was never locked starts open', L.wasLocked(s), false);
  L.keepLocked(true, DIYA, { storage: s, own: true });
  eq('locked, then a refresh: still locked', L.wasLocked(s), true);
  L.keepLocked(false, DIYA, { storage: s, own: true });
  eq('unlocked, then a refresh: open', [L.wasLocked(s), Object.keys(s.all())], [false, [`transactions_${DIYA}`, 'walletThemeMode']]);
  L.keepLocked(true, DIYA, { storage: s, own: true });
  B.removeCopies(s, DIYA);
  eq('signing out forgets it, so the next sign-in isn\'t locked', L.wasLocked(s), false);
}
{
  const local = store({ walletOwnComputer: '1' });
  L.keepLocked(true, DIYA, { storage: local, own: true });
  await B.forgetComputer(local, store(), { waiting: async () => false, drop: async () => {} }, 0);
  eq('…the website\'s Sign out too', L.wasLocked(local), false);
}
{
  const local = store({ walletOwnComputer: '1', [`transactions_${DIYA}`]: '[1]' });
  L.keepLocked(true, DIYA, { storage: local, own: true });
  B.forgetLock(local);
  eq('signing in on the website opens it, and nothing else goes', [L.wasLocked(local), Object.keys(local.all())], [false, [`transactions_${DIYA}`, 'walletOwnComputer']]);
}
{
  // Ravi's sign-in ended by itself while it was locked, and Diya signed in.
  const local = store();
  L.keepLocked(true, RAVI, { storage: local, own: true });
  L.keepLocked(false, DIYA, { storage: local, own: true });
  eq('nobody is locked out by the lock of whoever was there before', L.wasLocked(local), false);
}
eq('storage that\'s blocked: open, as before, and nothing fails', [L.wasLocked(blocked), (() => { L.keepLocked(true, DIYA, { storage: blocked, own: true }); return 'fine'; })()], [false, 'fine']);

// ── A page the browser dropped ───────────────────────────────────────────────
{
  const at = Date.UTC(2026, 11, 24, 6);
  const tab = store();
  L.keepLocked(false, DIYA, { storage: tab, own: false, now: at });
  eq('someone else\'s computer: back within 15 minutes, open', L.wasLocked(tab, at + 15 * MIN - 1), false);
  eq('…after them, locked, though the page was gone and nothing could lock it', L.wasLocked(tab, at + 15 * MIN), true);
  L.keepLocked(false, DIYA, { storage: tab, own: false, now: at + 10 * MIN });
  eq('…counted from the last touch', [L.wasLocked(tab, at + 24 * MIN), L.wasLocked(tab, at + 25 * MIN)], [false, true]);
  L.keepLocked(true, DIYA, { storage: tab, own: false, now: at + 25 * MIN });
  eq('…and once locked, it stays, whatever the clock says', [L.wasLocked(tab, at - DAY), L.wasLocked(tab, at + DAY)], [true, true]);

  const local = store({ walletOwnComputer: '1' });
  L.keepLocked(false, DIYA, { storage: local, own: true, now: at });
  eq('their own computer: opened again the next day, not locked', L.wasLocked(local, at + DAY), false);

  const theirs = store(), was = store();
  L.keepLocked(false, DIYA, { storage: was, own: false, now: at });
  C.saidOwn(theirs, was);
  eq('…nor by the time this tab had before they said it\'s theirs', L.wasLocked(theirs, at + DAY), false);
}

// ── 15 minutes untouched ─────────────────────────────────────────────────────
/** A clock whose timers wait while the computer sleeps, as a laptop's do. */
const clock = () => {
  let t = 1_000_000, ids = 0;
  const timers = new Map();
  return {
    now: () => t,
    after: (fn, ms) => { timers.set(++ids, { at: t + ms, fn }); return ids; },
    cancel: id => { timers.delete(id); },
    run: ms => {
      const end = t + ms;
      for (;;) {
        const due = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        t = due[1].at; timers.delete(due[0]); due[1].fn();
      }
      t = end;
    },
    sleep: ms => { t += ms; for (const x of timers.values()) x.at += ms; },
    setBack: ms => { t -= ms; for (const x of timers.values()) x.at -= ms; },
    set: () => ids,
  };
};
const watch = (byClock = true) => {
  const c = clock();
  const seen = { locked: 0, used: 0 };
  return { c, seen, idle: L.watchIdle({ lock: () => { seen.locked++; }, inUse: () => { seen.used++; }, byClock, clock: c }) };
};
{
  const { c, seen } = watch();
  c.run(15 * MIN - 1);
  eq('not before 15 minutes', seen.locked, 0);
  c.run(1);
  eq('15 minutes untouched: locked', seen.locked, 1);
}
{
  const { c, seen, idle } = watch();
  c.run(10 * MIN); idle.touched(); c.run(14 * MIN);
  eq('a touch starts the 15 minutes again', seen.locked, 0);
  c.run(MIN);
  eq('…and they run out from there', seen.locked, 1);
}
{
  const { c, seen, idle } = watch();
  c.run(2000);
  const before = c.set();
  for (let i = 0; i < 500; i++) { idle.touched(); c.run(1); }
  eq('a mouse moving all the time restarts it once a second at most', [c.set() - before, seen.used], [1, 1]);
}
{
  const { c, seen, idle } = watch();
  c.run(5 * MIN); c.sleep(8 * HOUR); idle.touched();
  eq('a laptop that slept all night locks at the first touch', [seen.locked, seen.used], [1, 0]);
}
{
  const { c, seen, idle } = watch();
  c.run(5 * MIN); c.sleep(8 * HOUR); idle.back();
  eq('…and before it, once the page is in front', seen.locked, 1);
}
{
  const { c, seen, idle } = watch();
  c.run(5 * MIN); idle.back(); c.run(10 * MIN - 1);
  eq('looking at another tab for a while isn\'t being away, nor a touch', seen.locked, 0);
  c.run(1);
  eq('…the 15 minutes run from the last touch', seen.locked, 1);
}
{
  const { c, seen, idle } = watch();
  c.run(5 * MIN); c.setBack(HOUR);
  for (let i = 0; i < 20; i++) { idle.touched(); c.run(MIN); }
  eq('the computer\'s clock set back an hour: someone using the app isn\'t locked out', seen.locked, 0);
}
{
  const { c, seen, idle } = watch(false);
  c.run(5 * MIN); c.sleep(8 * HOUR); idle.back(); idle.touched();
  eq('a phone goes by its own rules for time away', seen.locked, 0);
  c.run(15 * MIN);
  eq('…and locks 15 minutes after the last touch, as before', seen.locked, 1);
}
{
  const { c, seen, idle } = watch();
  c.run(MIN); idle.stop(); c.run(HOUR);
  eq('locked or signed out: nothing more to watch', seen.locked, 0);
}

// ── Two tabs on their own computer ───────────────────────────────────────────
{
  const local = store({ walletOwnComputer: '1' });
  L.keepLocked(true, DIYA, { storage: local, own: true }); // the tab they left idle
  const c = clock();
  const idle = L.watchIdle({ lock: () => {}, inUse: () => L.keepLocked(false, DIYA, { storage: local, own: true }), byClock: true, clock: c });
  c.run(5000); idle.touched();
  eq('the tab in use undoes it, so refreshing that one doesn\'t lock it', L.wasLocked(local), false);
}

// ── Where the app uses it ────────────────────────────────────────────────────
const app = readFileSync(join(root, 'App.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
eq('the web app starts locked if it was', /useState\(\(\) => \(IS_WEB \? wasLocked\(\) : !__QA_BUILD__\)\)/.test(app), true);
eq('…keeps the lock as it changes', /if \(IS_WEB && user\) keepLocked\(isLocked, user\.uid\);/.test(app), true);
eq('…and watches by the clock on the web only', /watchIdle\(\{[\s\S]{0,200}byClock: IS_WEB/.test(app), true);

const page = name => readFileSync(join(root, 'site/src', name), 'utf8');
eq('every sign-in on the website opens the app the same way', ['routes/signin.tsx', 'routes/signup.tsx'].map(p => [/openApp\(\)/.test(page(p)), /location\.assign/.test(page(p))]), [[true, false], [true, false]]);
eq('…which takes the lock off first', /export function openApp\(\): void \{[^}]*forgetLock\(sessionStorage\);[^}]*forgetLock\(localStorage\);[\s\S]*?location\.assign\(APP_URL\);/.test(page('lib/firebase.ts')), true);

console.log(failures ? `\n${failures} of ${checks} lock checks failed` : `\nAll ${checks} lock checks passed`);
process.exit(failures ? 1 : 0);
