#!/usr/bin/env node
/**
 * Lock after you leave (utils/lockAfter.ts, Self → Account; App.tsx).
 *
 * Checks that:
 *   - the choices run from straight away to five minutes, and the test build
 *     adds Never and starts there, while the Play app starts at straight away
 *   - a stored value is cleaned: over five minutes comes back as five,
 *     anything not a time as the build's default, Never only in the test build
 *   - coming back locks once the time away reaches the chosen wait, never
 *     with Never
 *   - the words and chip labels read as the screen shows them
 *
 * Usage (after `npm ci`):
 *   node scripts/check-lock-after.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-lock-after-'));
const load = async (qa) => {
  const outfile = join(tmp, `lockAfter-${qa ? 'qa' : 'play'}.mjs`);
  await build({
    entryPoints: [join(root, 'utils', 'lockAfter.ts')],
    outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
    define: { __QA_BUILD__: JSON.stringify(qa) },
  });
  return import(pathToFileURL(outfile).href);
};

// The device's storage.
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => { store.delete(k); },
};

const play = await load(false);
const qa = await load(true);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// ── Choices and defaults ─────────────────────────────────────────────────────
eq('Play app: straight away to five minutes', play.lockAfterChoices(), [0, 15, 30, 60, 120, 300]);
eq('test build: the same, then Never', qa.lockAfterChoices(), [0, 15, 30, 60, 120, 300, -1]);
eq('Play app starts at straight away', play.lockAfterSeconds('a'), 0);
eq('test build starts at Never (its old way)', qa.lockAfterSeconds('a'), -1);

// ── Saving and cleaning ──────────────────────────────────────────────────────
play.setLockAfterSeconds('a', 30);
eq('a chosen time is kept', play.lockAfterSeconds('a'), 30);
eq('…for that account only', play.lockAfterSeconds('b'), 0);
play.setLockAfterSeconds('a', 900);
eq('more than five minutes is saved as five', play.lockAfterSeconds('a'), 300);
store.set('lockAfter_a', '3600');
eq('a stored hour reads as five minutes', play.lockAfterSeconds('a'), 300);
store.set('lockAfter_a', '-1');
eq('Never stored, read by the Play app: straight away', play.lockAfterSeconds('a'), 0);
eq('…and by the test build: Never', qa.lockAfterSeconds('a'), -1);
store.set('lockAfter_a', 'soon');
eq('not a time: the Play app locks straight away', play.lockAfterSeconds('a'), 0);
eq('…the test build: Never', qa.lockAfterSeconds('a'), -1);
store.set('lockAfter_a', '-40');
eq('a negative time: straight away', play.lockAfterSeconds('a'), 0);
eq('a part second is rounded', play.cleanLockAfter(14.6), 15);
eq('an empty value is not zero seconds in the test build', qa.cleanLockAfter(''), -1);
qa.setLockAfterSeconds('c', 60);
eq('the test build keeps a chosen time', qa.lockAfterSeconds('c'), 60);

// ── Coming back ──────────────────────────────────────────────────────────────
eq('straight away: any time away locks', play.lockOnReturn(200, 0), true);
eq('30 s, back after 29.9 s: no lock', play.lockOnReturn(29_900, 30), false);
eq('30 s, back after 30 s: locked', play.lockOnReturn(30_000, 30), true);
eq('5 min, back after 4 min 59 s: no lock', play.lockOnReturn(299_000, 300), false);
eq('5 min, back after an hour: locked', play.lockOnReturn(3_600_000, 300), true);
eq('Never: no lock however long', qa.lockOnReturn(86_400_000, -1), false);

// ── Words ────────────────────────────────────────────────────────────────────
eq('words', [0, 15, 30, 60, 120, 300, -1].map(play.lockAfterWords),
  ['Straight away', '15 seconds', '30 seconds', '1 minute', '2 minutes', '5 minutes', 'Never']);
eq('chips', [0, 15, 30, 60, 120, 300, -1].map(play.lockAfterChip),
  ['Now', '15 s', '30 s', '1 min', '2 min', '5 min', 'Never']);

console.log(failures ? `\n${failures} of ${checks} lock-after checks failed` : `\nAll ${checks} lock-after checks passed`);
process.exit(failures ? 1 : 0);
