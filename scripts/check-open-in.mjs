#!/usr/bin/env node
/**
 * Statements opened in Wall-ette from other apps (from 1.13.0).
 *
 * Runs services/incomingStatement.ts with a made-up file system, and reads
 * the iPhone and Android projects, to check that:
 *   - only file:// addresses of .pdf, .xlsx, .xls and .csv files count as
 *     statements, with their names decoded, whatever the case
 *   - an address reported twice in a moment is taken once, and again when
 *     opened again later; it's read as a File of the right type and its copy
 *     deleted, also when it can't be read or is too big for a statement
 *   - the iPhone app declares the four file types (Info.plist), opened as
 *     copies, and Android the same types for Open with and Share
 *     (AndroidManifest.xml), with the label and the same extensions in
 *     IncomingStatement.java
 *
 * Usage (after `npm ci`):
 *   node scripts/check-open-in.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-open-in-'));
// A made-up @capacitor/filesystem: files by address, and what was deleted.
const fake = join(tmp, 'filesystem.mjs');
writeFileSync(fake, `
export const files = new Map();
export const deleted = [];
export const Filesystem = {
  async stat({ path }) { if (!files.has(path)) throw new Error('missing'); return { size: files.get(path).length }; },
  async readFile({ path }) { if (!files.has(path)) throw new Error('missing'); return { data: Buffer.from(files.get(path)).toString('base64') }; },
  async deleteFile({ path }) { deleted.push(path); files.delete(path); },
};
`);
const bundle = join(tmp, 'open-in.mjs');
await build({
  stdin: {
    contents: [
      `export * from ${JSON.stringify(join(root, 'services', 'incomingStatement.ts'))};`,
      `export { files, deleted } from '@capacitor/filesystem';`,
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  alias: { '@capacitor/filesystem': fake },
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  logLevel: 'error',
});
const {
  statementFromUrl, setIncomingStatement, incomingStatement, onIncomingStatement, takeIncomingStatement,
  MAX_STATEMENT_BYTES, STATEMENT_TYPES, files, deleted,
} = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

let checks = 0;
let failures = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) {
    failures++;
    console.log(`  FAIL ${label}: got ${a}, expected ${e}`);
  }
};
const ok = (label, condition) => eq(label, Boolean(condition), true);

// ── Which addresses are statements ─────────────────────────────────────────
console.log('Which addresses are statements');
const inbox = 'file:///private/var/mobile/Containers/Data/Application/ABC/Documents/Inbox/';
eq('a PDF in the iPhone Inbox', statementFromUrl(`${inbox}Statement%20Nov.pdf`), { url: `${inbox}Statement%20Nov.pdf`, name: 'Statement Nov.pdf' });
eq('Excel, upper case', statementFromUrl(`${inbox}SBI.XLSX`)?.name, 'SBI.XLSX');
eq('old Excel', statementFromUrl(`${inbox}hdfc.xls`)?.name, 'hdfc.xls');
eq("Android's cache copy", statementFromUrl('file:///data/user/0/com.wallette.app/cache/statements/kotak.csv')?.name, 'kotak.csv');
eq('a query after the name', statementFromUrl(`${inbox}a.pdf?x=1`)?.name, 'a.pdf');
eq('a photo', statementFromUrl(`${inbox}scan.jpg`), null);
eq('no extension', statementFromUrl(`${inbox}statement`), null);
eq('a content address (Android passes copies, not these)', statementFromUrl('content://media/external/file/12'), null);
eq('an invite link', statementFromUrl('https://wall-ette.com/app/join/ABC123'), null);
eq('nothing', statementFromUrl(undefined), null);
eq('a folder', statementFromUrl(`${inbox}`), null);
eq('a badly encoded name stays as written', statementFromUrl(`${inbox}100%.pdf`)?.name, '100%.pdf');

// ── Taking it ──────────────────────────────────────────────────────────────
console.log('Taking it');
let calls = 0;
const stop = onIncomingStatement(() => { calls++; });
eq('nothing waiting', await takeIncomingStatement(), null);
const pdf = `${inbox}nov.pdf`;
files.set(pdf, new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]));
setIncomingStatement(statementFromUrl(pdf));
eq('it waits', incomingStatement()?.name, 'nov.pdf');
setIncomingStatement(statementFromUrl(pdf));
eq('the same address twice tells listeners once', calls, 1);
const file = await takeIncomingStatement();
eq('read as a File with its name', file?.name, 'nov.pdf');
eq('with its type', file?.type, 'application/pdf');
eq('and its bytes', [...new Uint8Array(await file.arrayBuffer())], [0x25, 0x50, 0x44, 0x46, 0x2d]);
eq('the copy is deleted', deleted.includes(pdf), true);
eq('nothing waits after', incomingStatement(), null);
setIncomingStatement(statementFromUrl(pdf));
eq('reported again in a moment: not taken again', incomingStatement(), null);
setIncomingStatement(statementFromUrl(pdf), Date.now() + 60_000);
eq('the same name opened again a minute later: taken again', incomingStatement()?.name, 'nov.pdf');
files.set(pdf, new Uint8Array([1]));
eq('and read again', (await takeIncomingStatement())?.size, 1);

const big = `${inbox}huge.pdf`;
files.set(big, new Uint8Array(MAX_STATEMENT_BYTES + 1));
setIncomingStatement(statementFromUrl(big));
let error = '';
try { await takeIncomingStatement(); } catch (e) { error = e.message; }
ok('too big: says so', /too big/.test(error) && error.includes('huge.pdf'));
eq('too big: deleted unread', deleted.includes(big), true);

const gone = `${inbox}gone.csv`;
setIncomingStatement(statementFromUrl(gone));
error = '';
try { await takeIncomingStatement(); } catch (e) { error = e.message; }
eq("can't be read: in the app's words", error, "Couldn't open gone.csv. Choose it again from the import screen.");
stop();

// ── The iPhone and Android projects ────────────────────────────────────────
console.log('The iPhone and Android projects');
const read = (path) => readFileSync(join(root, path), 'utf8');
const plist = read('ios/App/App/Info.plist');
const docTypes = /<key>CFBundleDocumentTypes<\/key>\s*<array>([\s\S]*?)<\/array>\s*<key>LSSupportsOpeningDocumentsInPlace/.exec(plist)?.[1] ?? '';
for (const uti of ['com.adobe.pdf', 'org.openxmlformats.spreadsheetml.sheet', 'com.microsoft.excel.xls', 'public.comma-separated-values-text']) {
  ok(`Info.plist: ${uti}`, docTypes.includes(`<string>${uti}</string>`));
}
ok('Info.plist: opened as a viewer, not the main app for them', /<string>Viewer<\/string>/.test(docTypes) && /<string>Alternate<\/string>/.test(docTypes));
ok('Info.plist: iOS hands over a copy (Documents/Inbox)', /<key>LSSupportsOpeningDocumentsInPlace<\/key>\s*<false\/>/.test(plist));

const manifest = read('android/app/src/main/AndroidManifest.xml');
const filters = [...manifest.matchAll(/<intent-filter android:label="@string\/statement_label">([\s\S]*?)<\/intent-filter>/g)].map(m => m[1]);
eq('Android: two filters, Open with and Share', filters.length, 2);
const mimes = ['application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'text/comma-separated-values'];
for (const [i, f] of filters.entries()) {
  ok(`Android filter ${i + 1}: every statement type`, mimes.every(m => f.includes(`android:mimeType="${m}"`)));
}
ok('Android: Open with takes content addresses only', /action\.VIEW[\s\S]*android:scheme="content"/.test(filters[0] ?? '') && !/android:scheme="file"/.test(filters[0] ?? ''));
ok('Android: Share', /action\.SEND/.test(filters[1] ?? ''));
ok('Android: the label', /<string name="statement_label">Import to Wall-ette<\/string>/.test(read('android/app/src/main/res/values/strings.xml')));
const java = read('android/app/src/main/java/com/wallette/app/IncomingStatement.java');
eq('Android copies the same extensions the import reads', /new String\[\] \{([^}]*)\}/.exec(java)?.[1].replace(/[\s"]/g, '').split(',').sort(), Object.keys(STATEMENT_TYPES).sort());

console.log(failures ? `\n${failures} of ${checks} checks failed` : `\nAll ${checks} checks passed`);
process.exit(failures ? 1 : 0);
