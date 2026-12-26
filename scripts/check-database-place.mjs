#!/usr/bin/env node
/**
 * Where Wall·ette keeps its data and runs its server (from 1.15.2): one
 * database, `mumbai`, in Google's Mumbai region (asia-south1), and the
 * functions beside it. Until then both were in the US: the database Firebase
 * calls (default), and us-central1.
 *
 * A piece left behind would read an empty database or write to the old one, so
 * this holds each to the same two names by running it: the app, the page that
 * adds payments while the Android app is closed, the address the app calls the
 * server at, Firestore's REST address, the website, every function and what it
 * listens to, the deploy settings and the owner's tool. It also holds the two
 * copies of the browser clean-up to the name Firestore gives this database's
 * cache.
 *
 * Usage: node scripts/check-database-place.mjs   (from the repo root)
 */
import { build } from 'esbuild'; // installed with Vite
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DATABASE = 'mumbai';
const REGION = 'asia-south1';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = f => readFileSync(join(root, f), 'utf8');
const outDir = join(root, 'node_modules', '.cache', 'check-database-place');
mkdirSync(outDir, { recursive: true });

let failures = 0;
let checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

/** Bundles one of our files with Firebase and the phone stubbed; what it asks Firebase for lands in globalThis.asked. */
globalThis.asked = [];
const STUBS = {
  'firebase/app': "export const initializeApp = () => ({}); export const getApp = () => ({}); export const getApps = () => [];",
  'firebase/auth': [
    'initializeAuth', 'onAuthStateChanged',
  ].map(n => `export const ${n} = () => ({ authStateReady: async () => {} });`).join('')
    + 'export const setPersistence = async () => {}; export class browserPopupRedirectResolver {}'
    + ['browserLocalPersistence', 'browserSessionPersistence', 'indexedDBLocalPersistence'].map(n => `export const ${n} = {};`).join(''),
  'firebase/firestore': "export const initializeFirestore = (app, settings, id) => { asked.push(['database', id]); return {}; };"
    + "export const getFirestore = (app, id) => { asked.push(['database', id]); return {}; };"
    + ['memoryLocalCache', 'memoryLruGarbageCollector', 'persistentLocalCache', 'collection', 'doc', 'documentId', 'getDoc', 'getDocs', 'query', 'where',
      'deleteField', 'writeBatch'].map(n => `export const ${n} = () => ({});`).join('')
    + 'export class FieldPath {}',
  'firebase/functions': "export const getFunctions = (app, region) => { asked.push(['region', region]); return {}; }; export const httpsCallable = () => async () => ({ data: 'answer' });",
  '@capacitor/core': 'export const Capacitor = { isNativePlatform: () => false, getPlatform: () => "web" };',
};
const stub = {
  name: 'stub',
  setup(b) {
    b.onResolve({ filter: /^(firebase\/|@capacitor\/)/ }, a => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: STUBS[a.path] ?? `export default {}; throw new Error('No stub for ${a.path}')`, loader: 'js' }));
  },
};
async function load(file, as = file.replace(/\W+/g, '-')) {
  const outfile = join(outDir, `${as}.mjs`);
  await build({
    entryPoints: [join(root, file)], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
    plugins: [stub], define: { 'import.meta.env': '{}' }, alias: { '@': join(root, 'site', 'src') },
  });
  globalThis.asked = [];
  return import(`${pathToFileURL(outfile).href}?${Date.now()}`);
}
// The pages these files run in.
const noStore = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0, clear() {} };
Object.assign(globalThis, { localStorage: noStore, sessionStorage: noStore, window: globalThis, addEventListener() {} });

// ── The app ──────────────────────────────────────────────────────────────────
await load('services/firebase.ts');
eq('the app opens the database in Mumbai', globalThis.asked, [['database', DATABASE]]);

await load('background/capture.ts');
eq('payments added while the app is closed go there too', globalThis.asked, [['database', DATABASE]]);

const { callFunction } = await load('services/functions.ts');
await callFunction('anything');
eq('the app calls the server in Mumbai', globalThis.asked, [['region', REGION]]);

const { listOldEntries } = await load('services/monthStore.ts');
const addresses = [];
await listOldEntries({ projectId: 'p', token: async () => 't', fetch: async url => { addresses.push(String(url).split('?')[0]); return new Response('{}'); } }, 'u1');
eq("Firestore's REST address names it", addresses, [`https://firestore.googleapis.com/v1/projects/p/databases/${DATABASE}/documents/users/u1/transactions`]);

// ── The website ──────────────────────────────────────────────────────────────
const site = await load('site/src/lib/firebase.ts');
await site.firestore();
eq('the website (sign-up, its forms) opens the same database', globalThis.asked, [['database', DATABASE]]);

// ── What a browser may keep ──────────────────────────────────────────────────
// Firestore names its cache after the project, and a named database after a dot
// (@firebase/firestore, indexedDbStoragePrefix). The clean-up looks for both the
// new one and the one versions before 1.15.2 left.
for (const file of ['services/browserCopies.ts', 'site/src/lib/browser-copies.ts']) {
  const looked = new Set();
  const never = () => ({ set onsuccess(f) {}, set onerror(f) {}, set onupgradeneeded(f) {} });
  globalThis.indexedDB = { open: name => { looked.add(name); return never(); }, deleteDatabase: name => { looked.add(`drop ${name}`); return never(); } };
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = f => realTimeout(f, 0);
  const { browserCache } = await load(file);
  await browserCache.waiting();
  await browserCache.drop();
  globalThis.setTimeout = realTimeout;
  const caches = ['firestore/[DEFAULT]/wall-e-7a113/main', `firestore/[DEFAULT]/wall-e-7a113.${DATABASE}/main`];
  eq(`${file} looks after both caches`, [...looked].sort(), [...caches, ...caches.map(c => `drop ${c}`)].sort());
}

// ── The server ───────────────────────────────────────────────────────────────
execSync('npx tsc -p functions', { cwd: root, stdio: 'inherit' });
process.env.GCLOUD_PROJECT ??= 'demo-wallette';
process.env.FIREBASE_CONFIG ??= JSON.stringify({ projectId: process.env.GCLOUD_PROJECT });
const fns = await import(pathToFileURL(join(root, 'functions', 'lib', 'index.js')).href);
const endpoints = Object.entries(fns).filter(([, f]) => f?.__endpoint).map(([name, f]) => ({ name, ...f.__endpoint }));
eq('there are functions to check', endpoints.length > 25, true);
eq('every function runs in Mumbai', endpoints.filter(e => JSON.stringify(e.region) !== JSON.stringify([REGION])).map(e => e.name), []);
const listening = endpoints.filter(e => e.eventTrigger?.eventType?.startsWith('google.cloud.firestore'));
eq('some listen to the database', listening.length, 6);
eq('and each listens to the one in Mumbai', listening.filter(e => e.eventTrigger.eventFilters?.database !== DATABASE).map(e => e.name), []);
const place = await import(pathToFileURL(join(root, 'functions', 'lib', 'place.js')).href);
eq('the server reads and writes the same one', [place.DATABASE, place.REGION], [DATABASE, REGION]);
eq('through that name', /getFirestore\(DATABASE\)/.test(read('functions/src/index.ts')), true);
eq("so does the owner's tool", /getFirestore\(DATABASE\)/.test(read('scripts/plans-admin.mjs')), true);

// ── Deploying ────────────────────────────────────────────────────────────────
// Without a place, the Firebase CLI makes a database that isn't there yet in the US.
const { firestore } = JSON.parse(read('firebase.json'));
eq('the rules and indexes go to the database in Mumbai', firestore, {
  database: DATABASE, location: REGION, rules: 'firestore.rules', indexes: 'firestore.indexes.json',
});

// ── Nothing left behind ──────────────────────────────────────────────────────
const sources = execSync("git ls-files '*.ts' '*.tsx'", { cwd: root, encoding: 'utf8' }).trim().split('\n');
const code = f => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
// Only the move itself names the old database: it takes a phone's unsent entries out of it.
eq('no code names the old region or database', sources.filter(f => /us-central1|databases\/\(default\)/.test(code(f))), ['services/moveHomeRules.ts']);

console.log(failures ? `\n${failures} of ${checks} checks failed` : `All ${checks} checks passed`);
process.exit(failures ? 1 : 0);
