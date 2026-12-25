#!/usr/bin/env node
/**
 * Who makes Wall·ette, who backs it and how to reach them (from 1.15.2):
 *   - the app (utils/site.ts) and the website (site/src/lib/site.ts) give the
 *     same maker, email address, phone number and hours, office address, and
 *     line about what SERNET does
 *   - the phone number, the address and that line are written out once in the
 *     app and once on the website, so a change can't leave an old one behind
 *   - the file AI assistants read (llms.txt) has the address and the line
 * What the pages and the screen show of it: site/src/test/who-we-are.test.tsx,
 * and scripts/check-iphone-words.mjs for Account → About.
 *
 * Usage: node scripts/check-who-we-are.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-who-'));
writeFileSync(join(tmp, 'entry.ts'), [
  `export * as app from ${JSON.stringify(join(root, 'utils', 'site.ts'))};`,
  `export { COMPANY as site } from ${JSON.stringify(join(root, 'site', 'src', 'lib', 'site.ts'))};`,
].join('\n'));
await build({ entryPoints: [join(tmp, 'entry.ts')], outfile: join(tmp, 'facts.mjs'), bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
const { app, site } = await import(pathToFileURL(join(tmp, 'facts.mjs')).href);
rmSync(tmp, { recursive: true, force: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// ── One set of facts ──
eq('who makes it', [app.MAKER, site.legalName], ['Akshat Vora', 'Akshat Vora']);
eq('the email address', app.SUPPORT_EMAIL, site.supportEmail);
eq('the phone number, in both', [app.SUPPORT_PHONE, site.phone], ['+91 88504 90510', '+91 88504 90510']);
eq('…and a link a phone can call', [app.SUPPORT_PHONE_URL, site.phoneUrl], ['tel:+918850490510', 'tel:+918850490510']);
eq('when it is answered', [app.SUPPORT_HOURS, site.hours], ['Monday to Friday, 10:00 to 18:00 IST', 'Monday to Friday, 10:00 to 18:00 IST']);
const OFFICE = 'B/201, Hemu Classic Premises CS Ltd, 67, S V Road, Opp. New Era Cinema, Malad (West), Mumbai, Maharashtra 400064, India';
eq('the office, on one line', [app.OFFICE_ADDRESS, site.address], [OFFICE, OFFICE]);
eq('…and over a few', site.addressLines?.join(', '), OFFICE);
const SERNET = "SERNET Financial Services Private Limited publishes Wall·ette's iPhone app. It doesn't advise on, approve or guarantee anything in it.";
eq('what SERNET does and does not do', [app.BACKER_ROLE, site.backerRole], [SERNET, SERNET]);

// ── Written out once in each ──
const under = (dir, ext) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir), { recursive: true }) : []).map(f => join(dir, String(f)).replace(/\\/g, '/')).filter(f => ext.test(f) && !f.includes('node_modules'));
const code = [...['components', 'services', 'utils', 'context', 'background', 'site/src'].flatMap(d => under(d, /\.tsx?$/)), 'App.tsx', 'index.tsx'].filter(f => !/\.test\.tsx?$/.test(f));
const read = f => readFileSync(join(root, f), 'utf8');
for (const [what, re] of [['the phone number', /88504\s*90510/], ['the office', /Hemu Classic/], ["SERNET's line", /advise on, approve or guarantee anything in it\."/]]) {
  eq(`${what} is written out only in the two lists of facts`, code.filter(f => re.test(read(f))).sort(), ['site/src/lib/site.ts', 'utils/site.ts']);
}

// ── The file AI assistants read ──
const llms = read('site/public/llms.txt');
eq('llms.txt has the office and what SERNET does', [llms.includes(OFFICE), llms.includes(SERNET)], [true, true]);

console.log(failures ? `\n${failures} of ${checks} who-we-are checks failed` : `\nAll ${checks} who-we-are checks passed`);
process.exit(failures ? 1 : 0);
