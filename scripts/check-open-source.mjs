#!/usr/bin/env node
/**
 * Regression check for the open-source notices (from 1.15.2): Account → About
 * → Open-source software in the app, and wall-ette.com/open-source. Their
 * lists are assets/open-source/, made by scripts/open-source.py.
 *   - every package whose code is in the app's bundle is on the list, with
 *     its licence, its copyright notice and where it comes from
 *   - so is everything the website imports, and every library the Android and
 *     iPhone builds ask for by name
 *   - the Mozilla licence's two packages say where their exact source is
 *   - each phone sees its own list: an iPhone's names no other platform
 *     (Apple's guideline 2.3.10)
 *   - the page can be reached from About, the website's from its footer
 *
 * A package it names as missing: give it a name in scripts/open-source.py,
 * and run that again (the top of the file says how).
 *
 * Usage: node scripts/check-open-source.mjs
 */
import { build } from 'esbuild'; // installed with Vite
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { appPackages } from './open-source-web.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...path) => readFileSync(join(root, ...path), 'utf8');
let failures = 0;
let checks = 0;
const ok = (label, pass, detail = '') => {
  checks++;
  if (!pass) { failures++; console.log(`  FAIL ${label}${detail ? `: ${detail}` : ''}`); }
};
const none = (label, list) => ok(label, list.length === 0, list.slice(0, 12).join(', '));

const file = name => join(root, 'assets', 'open-source', name);
if (!existsSync(file('packages.json')) || !existsSync(file('licences.json'))) {
  console.log('  FAIL there are no notices: assets/open-source/packages.json and licences.json');
  process.exit(1);
}
const packages = JSON.parse(readFileSync(file('packages.json'), 'utf8'));
const licences = JSON.parse(readFileSync(file('licences.json'), 'utf8'));
const WHERE = ['app', 'android', 'iphone', 'site'];
const holds = where => new Set(packages[where].flatMap(p => p.holds));

console.log('The lists');
ok('one for the app, for each phone and for the website', JSON.stringify(Object.keys(packages)) === JSON.stringify(WHERE), Object.keys(packages).join());
for (const where of WHERE) {
  none(`${where}: every entry has a name, a licence with its text, a copyright notice and an address`,
    packages[where].filter(p => !p.name || !licences[p.licence]?.text || !/^(Copyright|©|\(c\))/i.test(p.copyright) || !/^https:\/\//.test(p.url) || !p.holds.length).map(p => p.name));
  ok(`${where}: nothing is listed twice`, holds(where).size === packages[where].flatMap(p => p.holds).length);
}
none('every licence kept is used', Object.keys(licences).filter(id => !WHERE.some(w => packages[w].some(p => p.licence === id))));
ok('the typefaces are under the Open Font License, Lucide under ISC', packages.app.filter(p => p.licence === 'ofl-1.1').length === 2 && packages.site.find(p => p.name === 'Lucide icons')?.licence === 'isc');
none('without the line breaks of an 80-column file, which break up lines on a phone', Object.keys(licences).filter(id => /[^\n]{50}[a-z,]\n[a-z]{2}/.test(licences[id].text)));
ok('the texts are whole', /Permission is hereby granted, free of charge/.test(licences.mit?.text) && /END OF TERMS AND CONDITIONS/.test(licences['apache-2.0']?.text) && /Exhibit B/.test(licences['mpl-2.0']?.text) && /SIL OPEN FONT LICENSE Version 1\.1/.test(licences['ofl-1.1']?.text));

console.log('The app');
const app = holds('app');
none('every package in the app’s bundle', (await appPackages()).filter(n => !app.has(n)));
none('what the styles and the icons come from', ['tailwindcss', '@fontsource-variable/inter', '@fontsource-variable/manrope', 'material-symbols', 'core-js'].filter(n => !app.has(n)));
none('nothing that has left package.json', [...app].filter(n => !['core-js', 'material-symbols'].includes(n) && !existsSync(join(root, 'node_modules', n, 'package.json'))));

console.log('The Mozilla licence: where the source is');
const mozilla = packages.app.filter(p => p.licence === 'mpl-2.0');
ok('two packages', mozilla.length === 2, mozilla.map(p => p.name).join());
for (const p of mozilla) {
  const { version } = JSON.parse(read('node_modules', p.holds[0], 'package.json'));
  ok(`${p.name}: version ${version}, unchanged, and its address`, new RegExp(`version ${version.replace(/\./g, '\\.')}\\b`, 'i').test(p.note) && /not changed/.test(p.note) && /^https:\/\/github\.com\//.test(p.url), p.note);
}

console.log('Android');
const android = holds('android');
const variables = Object.fromEntries([...read('android', 'variables.gradle').matchAll(/^\s*(\w+)\s*=\s*'([^']+)'/gm)].map(m => [m[1], m[2]]));
const plugins = [...read('android', 'app', 'capacitor.build.gradle').matchAll(/project\(':([\w-]+)'\)/g)].map(m => m[1]);
const folders = [...read('android', 'capacitor.settings.gradle').matchAll(/project\(':([\w-]+)'\)\.projectDir = new File\('\.\.\/(.+?)'\)/g)];
ok('the plugins and their folders are found', plugins.length > 5 && plugins.every(p => folders.some(f => f[1] === p)), plugins.join());
const gradle = [read('android', 'app', 'build.gradle'), ...folders.map(f => read(...f[2].split('/'), 'build.gradle'))];
const asked = gradle.flatMap(text => [...text.matchAll(/^\s*(?:implementation|api)\s*\(?\s*["']([\w.-]+:[\w.-]+):[^"']*["']/gm)].map(m => m[1]))
  // Facebook's sign-in is switched off (capacitor.config.ts), and Capacitor's own core is a project here.
  .filter(n => !n.startsWith('com.facebook.') && n !== 'com.capacitorjs:core');
ok('the builds ask for libraries by name', asked.length > 20, String(asked.length));
none('every library the Android builds ask for', [...new Set(asked)].filter(n => !android.has(n)));
none('and every plugin’s own code', folders.map(f => /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(f[2])[1]).filter(n => !app.has(n) && !android.has(n)));
ok('the versions are read from the build', !!variables.androidxCoreVersion);
const google = existsSync(file('google-android.txt')) ? readFileSync(file('google-android.txt'), 'utf8') : '';
none('…line by line, as Google has it', google.split('\n').filter(l => /^#.* # /.test(l)).map(l => l.slice(0, 60)));
ok('what Google lists inside its own libraries is kept whole', google.length > 100_000 && ['Protocol Buffers', 'ICU4C', 'zlib', 'Checker Framework', 'JSR 305'].every(n => google.includes(n)), `${google.length} characters`);

console.log('The iPhone');
const iphone = holds('iphone');
const swift = folders.map(f => join(root, ...f[2].split('/'), '..', 'Package.swift')).filter(existsSync).map(f => readFileSync(f, 'utf8'));
const swiftAsked = [...new Set([read('ios', 'App', 'CapApp-SPM', 'Package.swift'), ...swift].flatMap(t => [...t.matchAll(/\.package\(url:\s*"https:\/\/github\.com\/([^"]+?)(?:\.git)?"/g)].map(m => m[1])))].filter(n => !n.startsWith('facebook/'));
ok('the plugins ask for packages', swiftAsked.length >= 4, swiftAsked.join());
none('every package the iPhone build asks for', swiftAsked.filter(n => !iphone.has(n)));

console.log('The website');
const site = holds('site');
const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(join(dir, e.name)) : /\.(tsx?|css)$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : []));
// The kit's parts nothing on the website uses aren't in it (shadcn/ui).
const sources = files(join(root, 'site', 'src'));
const reached = new Set();
const walk = f => {
  if (!f || reached.has(f)) return;
  reached.add(f);
  for (const m of readFileSync(f, 'utf8').matchAll(/(?:from|import|import\()\s*["'](@\/|\.{1,2}\/)([^"']+)["']/g)) {
    const base = m[1] === '@/' ? join(root, 'site', 'src', m[2]) : resolve(dirname(f), m[1] + m[2]);
    walk([base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find(x => sources.includes(x)));
  }
};
for (const f of sources) if (/[\\/]routes[\\/]|[\\/](router|start|client)\.tsx?$/.test(f)) walk(f);
const wanted = new Set([...reached].flatMap(f => [...readFileSync(f, 'utf8').matchAll(/(?:from\s+|import\s+|@import\s+)["']((?:@[\w-]+\/)?[\w.-]+)(?:\/[^"']*)?["']/g)].map(m => m[1])).filter(n => !n.startsWith('.') && existsSync(join(root, 'site', 'node_modules', n, 'package.json'))));
ok('its pages are followed', reached.size > 40 && wanted.size > 8, `${reached.size} files, ${wanted.size} packages`);
none('every package its pages use', [...wanted].filter(n => !site.has(n)));
ok('and the kit its buttons and lists come from', site.has('shadcn/ui'));

console.log('What each phone shows');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-open-source-'));
writeFileSync(join(tmp, 'entry.tsx'), `
  import React from 'react';
  import { renderToStaticMarkup } from 'react-dom/server';
  import { googleNotices, noticesFor } from ${JSON.stringify(join(root, 'services', 'openSource.ts'))};
  import { Notices } from ${JSON.stringify(join(root, 'components', 'account', 'OpenSource.tsx'))};
  export const groups = platform => noticesFor(platform, globalThis.__packages, globalThis.__licences);
  export const google = googleNotices;
  export const text = platform => renderToStaticMarkup(<Notices groups={groups(platform)} open />).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\\s+/g, ' ');
`);
globalThis.__packages = packages;
globalThis.__licences = licences;
await build({
  entryPoints: [join(tmp, 'entry.tsx')], outfile: join(tmp, 'entry.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node20', logLevel: 'error', jsx: 'automatic',
  nodePaths: [join(root, 'node_modules')], define: { 'import.meta.env.BASE_URL': '"/"', __APP_VERSION__: '"0"' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  loader: { '.json': 'json' },
  plugins: [{
    name: 'stand-ins',
    setup(b) {
      b.onResolve({ filter: /^@capacitor\/core$/ }, () => ({ path: 'capacitor', namespace: 'stand-in' }));
      b.onResolve({ filter: /\?(raw|url|inline)$/ }, () => ({ path: 'text', namespace: 'stand-in' }));
      b.onLoad({ filter: /.*/, namespace: 'stand-in' }, a => ({ contents: a.path === 'text' ? "module.exports = '';" : "exports.Capacitor = { getPlatform: () => 'web', isNativePlatform: () => false, isPluginAvailable: () => false }; exports.registerPlugin = () => ({});", loader: 'js' }));
    },
  }],
});
const page = await import(pathToFileURL(join(tmp, 'entry.mjs')).href);
const parts = platform => page.groups(platform).flatMap(g => g.parts);
// One row for a project that's in both lists: Capacitor.
const rows = (...lists) => new Set(lists.flat().map(p => `${p.name} ${p.copyright}`)).size;
ok('an Android phone: the app’s and Android’s', parts('android').length === rows(packages.app, packages.android) && parts('android').length > packages.app.length + 10);
ok('an iPhone: the app’s and the iPhone’s', parts('ios').length === rows(packages.app, packages.iphone) && parts('ios').length > packages.app.length + 6);
ok('the web app: the app’s', parts('web').length === packages.app.length);
const iphoneText = page.text('ios');
// The Apache licence's own appendix speaks of no phone; Material Symbols, Firebase and Capacitor name none either.
none('an iPhone’s names no other platform', ['Android', 'Google Play', 'Play Store', 'Huawei', 'Windows Phone', 'Kotlin'].filter(w => iphoneText.includes(w)));
for (const platform of ['android', 'ios', 'web']) {
  const t = page.text(platform);
  none(`${platform}: each copyright notice is on the page`, parts(platform).map(p => p.copyright).filter(c => !t.includes(c.replace(/\s+/g, ' '))));
  ok(`${platform}: with the licences’ texts`, /Permission is hereby granted, free of charge/.test(t) && /END OF TERMS AND CONDITIONS/.test(t));
}
const lists = page.google(google);
ok('Google’s own list opens as its parts', lists.apache.length > 50 && lists.notices.length > 15 && lists.notices.every(n => n.name && n.text.length > 100) && lists.notices.some(n => n.name === 'zlib'), `${lists.apache.length} and ${lists.notices.length}`);
rmSync(tmp, { recursive: true, force: true });

console.log('Getting there');
ok('Account → About opens it', /Open-source software/.test(read('components', 'account', 'Profile.tsx')) && /SELF_OPEN_SOURCE/.test(read('components', 'account', 'Profile.tsx')) && /case AppScreen\.SELF_OPEN_SOURCE:/.test(read('App.tsx')) && /\[AppScreen\.SELF_OPEN_SOURCE\]: AppScreen\.SELF_ABOUT/.test(read('App.tsx')));
ok('the website’s footer opens its page', /to: "\/open-source"/.test(read('site', 'src', 'components', 'site', 'Footer.tsx')) && existsSync(join(root, 'site', 'src', 'routes', 'open-source.tsx')));
const siteCopy = join(root, 'site', 'src', 'data', 'open-source.json');
ok('and has the same lists as the app', existsSync(siteCopy) && JSON.stringify(JSON.parse(readFileSync(siteCopy, 'utf8'))) === JSON.stringify({ licences, packages }));
ok('Google’s own list is published with it', /google-android\.txt/.test(read('scripts', 'build-hosting.mjs')));
ok('the Terms say where the notices are', /open-source/.test(read('site', 'src', 'components', 'site', 'LegalPage.tsx')));

console.log(failures ? `\n${failures} of ${checks} open-source checks FAILED` : `\nAll ${checks} open-source checks passed`);
process.exit(failures ? 1 : 0);
