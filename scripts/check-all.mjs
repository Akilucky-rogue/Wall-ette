#!/usr/bin/env node
/**
 * Runs the checks in this folder, one after the other: a line for each, and
 * what a failed one said. GitHub runs it on every push
 * (.github/workflows/checks.yml).
 *
 *   npm test                 the checks that need nothing but Node (about two minutes)
 *   npm run test:emulators   the ones of the rules and the server, on Firebase's emulators (needs Java 21)
 *   node scripts/check-all.mjs months pulse    only those whose name has one of the words
 *
 * A new check joins by being here as check-<name>.mjs. One that needs the
 * emulators says "not running: start this with firebase emulators:exec" and
 * fails without them, as the others do.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const words = process.argv.slice(2).filter(a => !a.startsWith('--'));
const emulators = process.argv.includes('--emulators');
if (emulators && !process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('The emulators are not running: npm run test:emulators starts them.');
  process.exit(1);
}
const text = name => readFileSync(join(root, 'scripts', name), 'utf8');
const needsThem = name => text(name).includes('not running: start this with firebase emulators:exec');
const checks = readdirSync(join(root, 'scripts'))
  .filter(name => /^check-.+\.mjs$/.test(name) && name !== 'check-all.mjs')
  .filter(name => (emulators ? text(name).includes('process.env.FIRESTORE_EMULATOR_HOST') : !needsThem(name)))
  .filter(name => !words.length || words.some(w => name.includes(w)));
if (!checks.length) {
  console.error(`No check has ${words.join(' or ')} in its name.`);
  process.exit(1);
}

const failed = [];
for (const name of checks) {
  const from = Date.now();
  const run = spawnSync(process.execPath, [join('scripts', name)], { cwd: root, encoding: 'utf8', timeout: 5 * 60_000, maxBuffer: 64 * 1024 * 1024 });
  const said = `${run.stdout}${run.stderr}`.trim();
  const ok = run.status === 0;
  if (!ok) failed.push(name);
  console.log(`${ok ? 'ok    ' : 'FAILED'} ${name.slice(6, -4).padEnd(22)} ${((Date.now() - from) / 1000).toFixed(1).padStart(5)} s`);
  if (!ok) console.log(`${run.error ? `${run.error.message}\n` : ''}${said.split('\n').slice(-60).join('\n')}\n`.replace(/^/gm, '       '));
}
console.log(failed.length ? `\n${failed.length} of ${checks.length} failed: ${failed.join(', ')}` : `\nAll ${checks.length} passed.`);
process.exit(failed.length ? 1 : 0);
