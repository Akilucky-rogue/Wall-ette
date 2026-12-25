#!/usr/bin/env node
/**
 * Fonts come from our own files (1.15.2): Google Fonts sees nothing of
 * anyone who opens the app, the website or a saved statement.
 *   - no page, stylesheet or saved file names Google's font servers
 *   - every icon the app draws is in assets/fonts/icons.woff2, which holds
 *     only those (scripts/icon-font.py; a missing one would show as its name)
 *   - a saved statement carries its fonts inside and asks nothing of the
 *     internet, the rupee sign included
 *   - the website and the app use the same Inter and Manrope files
 *   - the policies say so
 *
 * Usage: node scripts/check-fonts.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...path) => (existsSync(join(root, ...path)) ? readFileSync(join(root, ...path), 'utf8') : '');
let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

const under = (dir, ext) => readdirSync(join(root, dir), { recursive: true }).map(f => join(dir, String(f))).filter(f => ext.test(f) && !f.includes('node_modules'));
const app = ['components', 'services', 'utils', 'context', 'background'].flatMap(d => under(d, /\.tsx?$/)).concat('App.tsx', 'index.tsx');

// ── Nobody else's servers ──
const pages = [...app, 'index.html', 'capture.html', 'styles.css', ...under('site/src', /\.(tsx?|css)$/), ...under('site/public', /\.(html|txt|css)$/), ...under('public', /\.(html|css|svg)$/)];
eq("nothing names Google's font servers", pages.filter(f => /fonts\.(googleapis|gstatic)\.com/.test(read(f))), []);

// ── Every icon the app draws ──
const list = JSON.parse(read('scripts', 'icon-names.json') || '{"icons":[]}');
const have = new Set(list.icons);
const font = join(root, 'assets', 'fonts', 'icons.woff2');
eq('the font file and its list of icons go together', existsSync(font) ? createHash('sha256').update(readFileSync(font)).digest('hex') : 'no file', list.sha256);
eq('the stylesheet loads it', /@font-face\s*{[^}]*'Material Symbols Outlined'[^}]*url\('\.\/assets\/fonts\/icons\.woff2'\)/.test(read('styles.css')), true);

/** The end of an opening tag: the first ">" outside quotes and braces. */
const tagEnd = (text, from) => {
  let depth = 0, quote = '';
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return i;
  }
  return -1;
};
const quoted = text => [...text.matchAll(/'([a-z][a-z0-9_]*)'|"([a-z][a-z0-9_]*)"/g)].map(m => m[1] ?? m[2]);
const drawn = new Map(); // icon → where
const add = (names, file) => names.forEach(n => { if (!drawn.has(n)) drawn.set(n, file); });
for (const file of app) {
  const text = read(file);
  // The words between an icon's tags: a name, or the names an expression chooses between (what follows "?", ":" or "??").
  for (const m of text.matchAll(/<(?:span|i)\b/g)) {
    const end = tagEnd(text, m.index);
    if (end < 0 || !text.slice(m.index, end).includes('material-symbols-outlined')) continue;
    const inside = text.slice(end + 1, text.indexOf('</', end)).trim();
    if (/^[a-z0-9_]+$/.test(inside)) add([inside], file);
    else for (const c of inside.matchAll(/(?:\?\?|[?:{])\s*(?:'([a-z0-9_]+)'|"([a-z0-9_]+)")/g)) add([c[1] ?? c[2]], file);
  }
  // Names handed on: icon="…", icon: '…', icon={x ? '…' : '…'}, and the categories' table.
  for (const m of text.matchAll(/\b(?:icon|backIcon)(?:=|:\s*)(?:"([a-z0-9_]+)"|'([a-z0-9_]+)')/g)) add([m[1] ?? m[2]], file);
  for (const m of text.matchAll(/\bicon=\{([^}]*\?[^}]*)\}/g)) add([...m[1].matchAll(/[?:]\s*'([a-z0-9_]+)'/g)].map(c => c[1]), file);
}
add(quoted(read('utils', 'categoryIcon.ts').replace(/['"][^'"]*['"]\s*:/g, '')).filter(n => have.has(n) || /_/.test(n)), 'utils/categoryIcon.ts');
eq('icons were found', drawn.size > 150, true);
eq('every icon the app draws is in the font (scripts/icon-font.py)', [...drawn].filter(([n]) => !have.has(n)).map(([n, f]) => `${n} in ${f}`), []);

// ── A saved statement ──
{
  const tmp = mkdtempSync(join(tmpdir(), 'wallette-fonts-'));
  writeFileSync(join(tmp, 'entry.ts'), ['statementReport', 'statementFonts'].filter(f => read('services', `${f}.ts`)).map(f => `export * from ${JSON.stringify(join(root, 'services', `${f}.ts`))};`).join('\n'));
  await build({
    entryPoints: [join(tmp, 'entry.ts')], outfile: join(tmp, 'report.mjs'), bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
    plugins: [{ name: 'inline', setup(b) {
      b.onResolve({ filter: /\.woff2\?inline$/ }, a => ({ path: resolve(a.resolveDir, a.path.replace('?inline', '')), namespace: 'inline' }));
      b.onLoad({ filter: /.*/, namespace: 'inline' }, a => ({ contents: readFileSync(a.path), loader: 'dataurl' }));
    } }],
  });
  const R = await import(pathToFileURL(join(tmp, 'report.mjs')).href);
  rmSync(tmp, { recursive: true, force: true });
  const entry = (date, type, amount, category, merchant) => ({ id: date, date, type, amount, category, merchant, note: '' });
  const { html } = R.buildStatementHtml({
    transactions: [entry('2026-11-01', 'INCOME', 85000, 'Salary', 'NEFT/NORTHWIND LABS'), entry('2026-11-03', 'EXPENSE', 22000, 'Rent', 'UPI/DR/<img src=x>')],
    isMoved: () => false, period: 'QUARTER', now: new Date(2026, 10, 20, 12), money: n => `₹${n}`, currency: 'INR', openingBalance: 0, fonts: R.statementFonts,
  });
  const asks = [...html.matchAll(/<link\b[^>]*>|@import[^;]*|\bsrc="(?!data:)[^"]*"|url\((?!['"]?(?:data:|#))[^)]*\)/g)].map(m => m[0].slice(0, 80));
  eq('it asks nothing of the internet', asks, []);
  const faces = [...html.matchAll(/@font-face\{font-family:(\w+);[^}]*?src:url\(data:font\/woff2;base64,([A-Za-z0-9+/=]+)\)[^}]*?(?:unicode-range:([^;}]+))?\}/g)].map(m => [m[1], m[2].length > 1000, m[3] ?? 'all']);
  eq('it carries Inter, with the rupee, and Manrope', [faces.map(f => f[0]), faces.every(f => f[1]), faces.some(f => f[0] === 'Inter' && /U\+20B9/i.test(f[2]))], [['Inter', 'Inter', 'Manrope'], true, true]);
  eq('…and is still a small file', html.length < 140_000, true);
}

// ── The website, and what the policies say ──
{
  const deps = file => JSON.parse(read(file)).dependencies;
  const fonts = d => [d['@fontsource-variable/inter'], d['@fontsource-variable/manrope']];
  eq('the website brings the same Inter and Manrope', fonts(deps('site/package.json')), fonts(deps('package.json')));
  const css = read('site', 'src', 'styles.css');
  eq('…and uses them', [/--font-sans: "Inter Variable"/.test(css), /--font-display: "Manrope Variable"/.test(css)], [true, true]);
  const policies = read('site', 'src', 'components', 'site', 'LegalPage.tsx');
  eq('the policies: from our own files since 1.15.2', [(policies.match(/From version 1\.15\.2, fonts come with the app and this website/g) ?? []).length, /load fonts from Google Fonts/.test(policies)], [2, false]);
}

console.log(failures ? `\n${failures} of ${checks} font checks failed` : `\nAll ${checks} font checks passed`);
process.exit(failures ? 1 : 0);
