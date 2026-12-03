#!/usr/bin/env node
/**
 * Account → Resources (1.13.0, services/resources.ts): the website's guides
 * in the app, in the website's own words (site/src/components/resources/
 * catalog.ts). Checks, without a network, that:
 *   - every resource on wall-ette.com/resources but the calculators (the
 *     app has those: Home → Calculate) is in the app, under the same slug,
 *     and the app has none the website doesn't
 *   - each bank guide has the website's name, official site and steps, in
 *     the same order
 *   - the payment codes and money terms are the website's, word for word
 *   - the budget sheet has the same rows and makes the same CSV, byte for
 *     byte (byte-order mark, every cell quoted, Windows line ends)
 *   - finding a term ignores case, looks in the meaning too, and an empty
 *     search shows them all
 *   - the app can reach it: the two screens, Back from each, the Account
 *     tab lit on both, and the row in Account
 *
 * Usage: node scripts/check-resources.mjs. Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-resources-'));
const load = async (file, name) => {
  const entry = join(tmp, `${name}.ts`);
  writeFileSync(entry, `export * from ${JSON.stringify(join(root, file))};\n`);
  const out = join(tmp, `${name}.mjs`);
  await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
  return import(pathToFileURL(out).href);
};
const app = await load('services/resources.ts', 'app');
const site = await load('site/src/components/resources/catalog.ts', 'site');
rmSync(tmp, { recursive: true, force: true });

let failures = 0, checks = 0;
const ok = (label, cond, extra = '') => { checks++; if (!cond) { failures++; console.log(`  FAIL ${label} ${extra}`); } };
const eq = (label, a, e) => ok(label, JSON.stringify(a) === JSON.stringify(e), `\n    app:     ${JSON.stringify(a)}\n    website: ${JSON.stringify(e)}`);

// The same resources, but the calculators
const siteGuides = site.resources.filter(r => r.group !== 'Calculators');
const appSlugs = app.RESOURCES.map(r => r.slug);
for (const r of siteGuides) ok(`in the app: ${r.slug}`, appSlugs.includes(r.slug));
for (const slug of appSlugs) ok(`on the website: ${slug}`, siteGuides.some(r => r.slug === slug));
ok('no calculators in the app (they are Home → Calculate)', !app.RESOURCES.some(r => site.resources.find(s => s.slug === r.slug)?.group === 'Calculators'));
eq('each slug once', [...new Set(appSlugs)].length, appSlugs.length);
ok('the website still has calculators to leave out', site.resources.some(r => r.group === 'Calculators'));

// Bank guides
const siteBanks = site.resources.filter(r => r.bank).map(r => r.bank);
eq('the same banks, in order', app.BANK_GUIDES.map(b => b.slug), siteBanks.map(b => b.slug));
for (const bank of siteBanks) {
  const mine = app.BANK_GUIDES.find(b => b.slug === bank.slug);
  if (!mine) continue;
  eq(`${bank.name}: name`, mine.name, bank.name);
  eq(`${bank.name}: official website`, mine.url, bank.url);
  ok(`${bank.name}: an https address`, /^https:\/\//.test(mine.url));
  eq(`${bank.name}: steps`, mine.steps, bank.steps);
  const listed = app.RESOURCES.find(r => r.slug === `${bank.slug}-statement`);
  ok(`${bank.name}: listed as a bank guide`, listed?.kind === 'bank' && listed.bank === mine);
}

// Terms
eq('payment codes', app.PAYMENT_TERMS, site.paymentTerms);
eq('money terms', app.FINANCE_TERMS, site.financeTerms);
for (const [label, terms] of [['payment codes', app.PAYMENT_TERMS], ['money terms', app.FINANCE_TERMS]]) {
  eq(`${label}: each term once`, new Set(terms.map(([t]) => t)).size, terms.length);
  ok(`${label}: every term has a meaning`, terms.every(([t, m]) => t.trim() && m.trim()));
}
ok('money terms run A to Z', app.FINANCE_TERMS.every(([t], i, all) => i === 0 || all[i - 1][0].localeCompare(t) < 0));

// The budget sheet
eq('budget sheet rows', app.BUDGET_SHEET_ROWS, site.budgetSheetRows);
const csv = app.budgetSheetCsv();
eq('budget sheet CSV, byte for byte', csv, site.budgetSheetCsv());
ok('CSV starts with a byte-order mark', csv.charCodeAt(0) === 0xfeff);
eq('CSV: a line per row, Windows line ends', csv.split('\r\n').length, app.BUDGET_SHEET_ROWS.length);
ok('CSV: every cell quoted', csv.slice(1).split('\r\n').every(line => /^"[^"]*"(,"[^"]*")*$/.test(line)));
eq('file name, as the website downloads it', app.BUDGET_SHEET_FILE, 'wallette-monthly-budget.csv');

// Finding a term
eq('search: empty shows all', app.findTerms(app.FINANCE_TERMS, '  ').length, app.FINANCE_TERMS.length);
eq('search: any case', app.findTerms(app.PAYMENT_TERMS, 'upi').map(([t]) => t), app.findTerms(app.PAYMENT_TERMS, 'UPI').map(([t]) => t));
ok('search: looks in meanings', app.findTerms(app.PAYMENT_TERMS, 'branch').some(([t]) => t === 'IFSC'));
eq('search: nothing matches', app.findTerms(app.FINANCE_TERMS, 'zzqx').length, 0);

// Choosing what the page shows
app.chooseResource('payment-codes');
eq('the chosen resource', app.chosenResource()?.slug, 'payment-codes');
app.chooseResource('not-a-resource');
eq('an unknown one: none', app.chosenResource(), undefined);

// Reaching it in the app
const read = f => readFileSync(join(root, f), 'utf8');
const types = read('types.ts'), appTsx = read('App.tsx'), nav = read('components/app/Navigation.tsx'), links = read('components/account/AccountLinks.tsx');
ok('screens: SELF_RESOURCES and SELF_RESOURCE', /SELF_RESOURCES = 'SELF_RESOURCES'/.test(types) && /SELF_RESOURCE = 'SELF_RESOURCE'/.test(types));
ok('Back: the list goes to Account', /\[AppScreen\.SELF_RESOURCES\]: AppScreen\.SELF,/.test(appTsx));
ok('Back: a guide goes to the list', /\[AppScreen\.SELF_RESOURCE\]: AppScreen\.SELF_RESOURCES,/.test(appTsx));
ok('App shows both', /case AppScreen\.SELF_RESOURCES:\s*\n\s*return <Resources /.test(appTsx) && /case AppScreen\.SELF_RESOURCE:\s*\n\s*return <Resources [^>]*page="guide"/.test(appTsx));
ok('the Account tab stays lit on both', /AppScreen\.SELF_RESOURCES, AppScreen\.SELF_RESOURCE\]/.test(nav));
// From 1.15.0 under Help, on Account's page and in its menu (components/account/AccountLinks.tsx).
ok('Account lists Resources', /title: 'Resources'[^\n]*open\(AppScreen\.SELF_RESOURCES\)/.test(links));

console.log(`resources: ${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
