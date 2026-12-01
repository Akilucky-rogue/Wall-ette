#!/usr/bin/env node
/**
 * Support's tool for two-factor sign-in: see whether an account has an
 * authenticator app, and remove it for someone who lost both the app and the
 * key. Remove it only after making sure the request comes from the account's
 * own email (a reply from that address, say); it lets them sign in with the
 * password or Google alone, and they can set two-factor up again in Self.
 *
 * Runs with a service account that can manage Firebase Authentication:
 *   GOOGLE_APPLICATION_CREDENTIALS=<key.json> node scripts/mfa-admin.mjs show <email or uid>
 *   GOOGLE_APPLICATION_CREDENTIALS=<key.json> node scripts/mfa-admin.mjs off <email or uid>
 *
 * Firebase Admin SDK, from functions/node_modules.
 */
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (!existsSync(join(root, 'functions', 'node_modules', 'firebase-admin'))) {
  console.error('Install the functions first: npm --prefix functions install');
  process.exit(1);
}
const require = createRequire(join(root, 'functions', 'package.json'));
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

const [command, who] = process.argv.slice(2);
const fail = msg => { console.error(msg); process.exit(1); };
if (!['show', 'off'].includes(command) || !who) fail('Usage: node scripts/mfa-admin.mjs show|off <email or uid>');

initializeApp({ projectId: 'wall-e-7a113' });
const auth = getAuth();
const user = who.includes('@') ? await auth.getUserByEmail(who) : await auth.getUser(who);
const factors = user.multiFactor?.enrolledFactors ?? [];
const describe = f => `${f.factorId} "${f.displayName ?? ''}", enrolled ${f.enrollmentTime}`;

console.log(`${user.email} (${user.uid}), email ${user.emailVerified ? 'confirmed' : 'not confirmed'}`);
if (!factors.length) {
  console.log('No second factor.');
  process.exit(0);
}
for (const f of factors) console.log(`  ${describe(f)}`);
if (command === 'off') {
  await auth.updateUser(user.uid, { multiFactor: { enrolledFactors: null } });
  console.log('Removed. They sign in with the password or Google alone, and can set two-factor up again in Self.');
}
