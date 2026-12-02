#!/usr/bin/env node
/**
 * Profile types (from 1.13.0, services/profileTypes.ts), with no Firestore.
 *
 * Checks that:
 *   - a profile as stored reads back with its type's details only; one from
 *     before types (a name only) is family; unknown values are dropped
 *   - what's stored for each type is only its own details, cleaned: names
 *     trimmed, a GSTIN in capitals with no spaces, an allowance in whole
 *     paise; invoices follow what a business does unless chosen
 *   - a GSTIN is checked for its shape, its state code and its check digit
 *     (published examples pass; one changed character fails)
 *   - the line under each name in Whose wallet, and which wallets keep books
 *
 * Usage (after `npm ci`): node scripts/check-profile-types.mjs
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'profile-types-'));
const outfile = join(dir, 'types.mjs');
await build({ entryPoints: [join(root, 'services/profileTypes.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error' });
const T = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};
const throws = (label, fn, message) => {
  checks++;
  try { fn(); failures++; console.log(`  FAIL ${label}: didn't refuse`); } catch (e) {
    if (message !== undefined && e.message !== message) { failures++; console.log(`  FAIL ${label}: said "${e.message}", expected "${message}"`); }
  }
};

// ── Reading ──
eq('a name only is family', T.asProfile('p1', { name: 'Amma', createdAt: '2026-01-01' }), { id: 'p1', name: 'Amma', createdAt: '2026-01-01', type: 'family' });
eq('a family member with details', T.asProfile('p2', { name: 'Riya', createdAt: 'x', type: 'family', relation: 'child', allowance: 250000 }),
  { id: 'p2', name: 'Riya', createdAt: 'x', type: 'family', relation: 'child', allowance: 250000 });
eq('an unknown type is family, its odd details dropped', T.asProfile('p3', { name: 'X', type: 'company', relation: 'cousin', allowance: 12.5, does: 'shop' }),
  { id: 'p3', name: 'X', createdAt: '', type: 'family' });
eq('a business, its invoices from what it does', T.asProfile('b', { name: 'Studio', type: 'business', does: 'agency', form: 'llp' }),
  { id: 'b', name: 'Studio', createdAt: '', type: 'business', does: 'agency', form: 'llp', invoices: true });
eq('a shop keeps none unless chosen', [T.asProfile('s', { name: 'S', type: 'business', does: 'shop' }).invoices, T.asProfile('s', { name: 'S', type: 'business', does: 'shop', invoices: true }).invoices], [false, true]);
eq('a business with odd details gets defaults', T.asProfile('b2', { name: 'B', type: 'business', does: 'mining', form: 'company', relation: 'child' }),
  { id: 'b2', name: 'B', createdAt: '', type: 'business', does: 'other', form: 'proprietorship', invoices: false });
eq('an HUF with its karta', T.asProfile('h', { name: 'Rao HUF', type: 'huf', karta: 'Ravi Rao', allowance: 100 }), { id: 'h', name: 'Rao HUF', createdAt: '', type: 'huf', karta: 'Ravi Rao' });

// ── What's stored ──
eq('family, cleaned', T.detailsToStore({ name: '  Riya   Rao ', type: 'family', relation: 'child', allowance: 200000, does: 'shop', karta: 'x' }),
  { name: 'Riya Rao', type: 'family', relation: 'child', allowance: 200000 });
eq('no allowance is none stored', T.detailsToStore({ name: 'Amma', type: 'family', allowance: 0 }), { name: 'Amma', type: 'family' });
throws('an allowance in part paise', () => T.detailsToStore({ name: 'A', type: 'family', allowance: 10.5 }), 'An allowance is up to ₹10,00,000 a month.');
throws('an allowance over ₹10 lakh', () => T.detailsToStore({ name: 'A', type: 'family', allowance: 100_000_001 }));
throws('no name', () => T.detailsToStore({ name: '   ', type: 'huf' }), 'A profile needs a name.');
eq('a freelancer keeps invoices, the GSTIN cleaned', T.detailsToStore({ name: 'Studio', type: 'business', does: 'freelance', form: 'proprietorship', gstin: '27 aapfu 0939 f1zv', relation: 'child' }),
  { name: 'Studio', type: 'business', does: 'freelance', form: 'proprietorship', invoices: true, gstin: '27AAPFU0939F1ZV' });
eq('a shop that chose invoices', T.detailsToStore({ name: 'Café', type: 'business', does: 'shop', form: 'partnership', invoices: true }),
  { name: 'Café', type: 'business', does: 'shop', form: 'partnership', invoices: true });
eq('a blank GSTIN is none', 'gstin' in T.detailsToStore({ name: 'Café', type: 'business', does: 'shop', form: 'llp', gstin: '  ' }), false);
throws('a GSTIN with a wrong check digit', () => T.detailsToStore({ name: 'C', type: 'business', does: 'shop', form: 'llp', gstin: '27AAPFU0939F1ZW' }), 'Its last character is wrong: check it against your GST certificate.');
eq('an HUF, its karta trimmed', T.detailsToStore({ name: 'Rao HUF', type: 'huf', karta: '  Ravi   Rao ', allowance: 5 }), { name: 'Rao HUF', type: 'huf', karta: 'Ravi Rao' });
eq('an HUF with no karta', T.detailsToStore({ name: 'Rao HUF', type: 'huf', karta: ' ' }), { name: 'Rao HUF', type: 'huf' });
eq('names cut to 40', T.detailsToStore({ name: 'x'.repeat(50), type: 'huf' }).name.length, 40);

// ── GSTINs ──
for (const g of ['27AAPFU0939F1ZV', '29AAGCB7383J1Z4']) eq(`a real GSTIN: ${g}`, T.gstinProblem(g), null);
eq('spaces and small letters are fine', T.gstinProblem(' 27aapfu0939f1zv '), null);
eq('one character changed', T.gstinProblem('27AAPFU0939F1ZX'), 'Its last character is wrong: check it against your GST certificate.');
eq('too short', T.gstinProblem('27AAPFU0939F1Z'), 'A GSTIN has 15 letters and numbers.');
eq('not its shape', T.gstinProblem('27AAPFU0939F1AV'), "That isn't a GSTIN's shape: two digits, a PAN, then three more.");
const fake = (state) => { const head = `${state}AAPFU0939F1Z`; return head + T.gstinCheckChar(head); };
eq('state 00 is no state', T.gstinProblem(fake('00')), "Its first two digits aren't a state's code.");
eq('state 39 is no state', T.gstinProblem(fake('39')), "Its first two digits aren't a state's code.");
eq('states 01, 38, 97 and 99 are', ['01', '38', '97', '99'].map(s => T.gstinProblem(fake(s))), [null, null, null, null]);

// ── Lines and books ──
const P = (d) => T.asProfile('p', { name: 'N', ...d });
eq('lines', [
  P({}), P({ type: 'family', relation: 'parent' }), P({ type: 'family', relation: 'other' }),
  P({ type: 'business', does: 'freelance', form: 'proprietorship', gstin: '27AAPFU0939F1ZV' }), P({ type: 'business', does: 'shop', form: 'llp' }),
  P({ type: 'huf', karta: 'Ravi Rao' }), P({ type: 'huf' }),
].map(T.profileLine), ['Family', 'Family · Parent', 'Family', 'Freelance · Proprietorship · GST', 'Shop · LLP', 'HUF · Karta Ravi Rao', 'Hindu Undivided Family']);
eq('books: a business and an HUF', [P({}), P({ type: 'business' }), P({ type: 'huf' }), null].map(T.keepsBooks), [false, true, true, false]);

console.log(failures ? `\n${failures} of ${checks} profile type checks failed` : `\n${checks}/${checks} profile type checks passed`);
process.exit(failures ? 1 : 0);
