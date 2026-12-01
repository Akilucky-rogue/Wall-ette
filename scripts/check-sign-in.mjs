#!/usr/bin/env node
/**
 * Sign-in check (Google and Apple).
 *
 * Runs utils/sha256.ts and services/signInText.ts, and reads the iPhone
 * project, to check that:
 *   - the SHA-256 behind Sign in with Apple's nonce matches Node's, by Web
 *     Crypto and by the plain version a page without Web Crypto uses, for
 *     every length around the 64-byte blocks and for non-English text
 *   - a closed picker, sheet or popup counts as cancelled, and nothing else does
 *   - Google's and Apple's failures read as the app's own words
 *   - "Signed in as …" names every way the account signs in
 *   - the iPhone app asks for Sign in with Apple (App.entitlements, set on the
 *     App target), capacitor.config.ts lets the plugin use it, and once Google's
 *     iOS client is set its reversed form is a URL scheme in Info.plist (else
 *     Google's SDK stops the app at the button)
 *
 * Usage (after `npm ci`):
 *   node scripts/check-sign-in.mjs
 *
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'wallette-sign-in-'));
const bundle = join(tmp, 'sign-in.mjs');
await build({
  stdin: {
    contents: [
      `export * from ${JSON.stringify(join(root, 'utils', 'sha256.ts'))};`,
      `export * from ${JSON.stringify(join(root, 'services', 'signInText.ts'))};`,
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  logLevel: 'error',
});
const {
  sha256Plain, sha256Hex,
  isSignInCancel, googleErrorMessage, appleErrorMessage, signInMethodsText,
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

// ── SHA-256 ────────────────────────────────────────────────────────────────
console.log('SHA-256');
const node = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hex = (bytes) => Buffer.from(bytes).toString('hex');
eq('"abc" (FIPS 180-4 example)', hex(sha256Plain(new TextEncoder().encode('abc'))),
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
eq('empty', hex(sha256Plain(new Uint8Array(0))), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
let lengthsMatch = true;
for (let n = 0; n <= 200; n++) {
  const bytes = randomBytes(n);
  if (hex(sha256Plain(new Uint8Array(bytes))) !== node(bytes)) { lengthsMatch = false; console.log(`  differs at ${n} bytes`); }
}
ok('plain version, every length 0–200 bytes', lengthsMatch);
const big = randomBytes(100_003);
eq('plain version, 100 kB', hex(sha256Plain(new Uint8Array(big))), node(big));
for (const text of ['wall·ette', 'नमस्ते ₹1,250', '🍎 sign in', 'a'.repeat(64)]) {
  eq(`Web Crypto, "${text.slice(0, 16)}"`, await sha256Hex(text), node(Buffer.from(text, 'utf8')));
}
// A page without Web Crypto (crypto.subtle missing): the plain version.
const subtle = Object.getOwnPropertyDescriptor(globalThis.crypto, 'subtle')
  ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(globalThis.crypto), 'subtle');
const realCrypto = globalThis.crypto;
Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues: realCrypto.getRandomValues.bind(realCrypto) }, configurable: true });
const nonce = hex(randomBytes(32));
eq('no Web Crypto: the plain version', await sha256Hex(nonce), node(Buffer.from(nonce, 'utf8')));
Object.defineProperty(globalThis, 'crypto', { value: realCrypto, configurable: true });
ok('Web Crypto back for the rest', subtle && globalThis.crypto.subtle);

// ── Cancelled or failed ────────────────────────────────────────────────────
console.log('Cancelled or failed');
ok("Apple's sheet closed (the plugin's code)", isSignInCancel({ code: 'USER_CANCELLED', message: 'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1001.)' }));
ok('popup closed', isSignInCancel({ code: 'auth/popup-closed-by-user' }));
ok('second popup', isSignInCancel({ code: 'auth/cancelled-popup-request' }));
ok("Google's picker closed", isSignInCancel(new Error('Sign-in cancelled by the user')));
ok('a wrong account is not a cancel', !isSignInCancel({ code: 'auth/user-mismatch' }));
ok('offline is not a cancel', !isSignInCancel({ code: 'auth/network-request-failed' }));

const apple1000 = { message: 'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1000.)' };
eq('Apple: no Apple Account on the phone', appleErrorMessage(apple1000),
  "Apple couldn't sign you in. Check this iPhone is signed in to an Apple Account in Settings, then try again.");
eq('Apple: error 10000 is not 1000', appleErrorMessage({ message: 'AuthorizationError error 10000.' }),
  "Sign in with Apple didn't work. Try again, or use your email.");
eq('Apple: switched off in Firebase', appleErrorMessage({ code: 'auth/operation-not-allowed' }),
  "Sign in with Apple isn't switched on yet. Use your email for now.");
eq('Apple: nonce refused', appleErrorMessage({ code: 'auth/missing-or-invalid-nonce' }), "Apple couldn't confirm your account. Try again.");
eq('Apple: another Apple Account', appleErrorMessage({ code: 'auth/user-mismatch' }), "That's a different Apple Account. Use the one you signed up with.");
eq('Apple: email taken', appleErrorMessage({ code: 'auth/account-exists-with-different-credential' }),
  'This email already has a Wall·ette account. Sign in the way you did before.');
eq('Google: email taken', googleErrorMessage({ code: 'auth/account-exists-with-different-credential' }),
  'This email already has a Wall·ette account. Sign in the way you did before.');
eq('Google: offline', googleErrorMessage({ code: 'auth/network-request-failed' }), "You're offline. Connect to the internet and try again.");
eq('Google: unknown build', googleErrorMessage(new Error('[28444] Developer console is not set up correctly.')),
  "Google sign-in isn't set up for this copy of Wall·ette yet. Use your email for now.");

// ── Signed in as … ─────────────────────────────────────────────────────────
console.log('Signed in as …');
eq('a password alone', signInMethodsText(['password']), '');
eq('nothing listed', signInMethodsText([]), '');
eq('Google', signInMethodsText(['google.com']), ' with Google');
eq('Google and a password', signInMethodsText(['google.com', 'password']), ', with Google or your password');
eq('Apple', signInMethodsText(['apple.com']), ' with Apple');
eq('Apple and a password', signInMethodsText(['password', 'apple.com']), ', with Apple or your password');
eq('Google and Apple', signInMethodsText(['apple.com', 'google.com']), ', with Google or Apple');
eq('all three', signInMethodsText(['apple.com', 'password', 'google.com']), ', with Google, Apple or your password');

// ── The iPhone project ─────────────────────────────────────────────────────
console.log('The iPhone project');
const read = (path) => readFileSync(join(root, path), 'utf8');
const entitlements = read('ios/App/App/App.entitlements');
ok('App.entitlements asks for Sign in with Apple',
  /<key>com\.apple\.developer\.applesignin<\/key>\s*<array>\s*<string>Default<\/string>\s*<\/array>/.test(entitlements));
const pbxproj = read('ios/App/App.xcodeproj/project.pbxproj');
eq('the App target uses it, Debug and Release', (pbxproj.match(/CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/g) ?? []).length, 2);
ok('capacitor.config.ts lets the plugin use Apple', /providers:\s*\{[^}]*\bapple:\s*true\b/.test(read('capacitor.config.ts')));
const iosClient = read('services/socialLogin.ts').match(/export const GOOGLE_IOS_CLIENT_ID(?::\s*string)?\s*=\s*'([^']*)';/)?.[1];
ok("Google's iOS client is readable in services/socialLogin.ts", iosClient !== undefined);
if (iosClient) {
  ok('the iOS client is an OAuth client ID', /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(iosClient));
  const scheme = `com.googleusercontent.apps.${iosClient.replace(/\.apps\.googleusercontent\.com$/, '')}`;
  ok(`Info.plist has the URL scheme ${scheme}`, read('ios/App/App/Info.plist').includes(`<string>${scheme}</string>`));
}

console.log(failures ? `\n${failures} of ${checks} checks failed` : `\nAll ${checks} checks passed`);
process.exit(failures ? 1 : 0);
