#!/usr/bin/env node
/**
 * Builds wall-ette.com for Firebase Hosting into hosting/:
 *   - the website (site/: prerendered pages, images, sitemap) at the root;
 *   - the web app (this repo, `vite build --base=/app/`) at /app;
 *   - 404.html from the website's not-found page;
 *   - .well-known/assetlinks.json (android/assetlinks.json), so invite links
 *     open the Android app (from 1.8.0), and from 1.13.0
 *     .well-known/apple-app-site-association (ios/apple-app-site-association),
 *     so they open the iPhone app too;
 *   - in every page, what it may run, load and send to (from 1.15.2,
 *     scripts/page-rules.mjs).
 * firebase.json serves hosting/, sends /app/... to the app, and redirects the
 * old /privacy.html and /terms.html to the website's pages. The Android app
 * still builds from `npm run build` into dist/, at the root.
 *
 * Usage: npm run build:hosting   (npm run deploy builds and publishes)
 */
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { giveRules } from './page-rules.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'site');
const out = join(root, 'hosting');
const run = (command, cwd) => execSync(command, { cwd, stdio: 'inherit' });

if (!existsSync(join(site, 'node_modules'))) run('npm ci', site);
run('npm run build', site);
run('npm run build:web', root);

rmSync(out, { recursive: true, force: true });
cpSync(join(site, 'dist', 'client'), out, { recursive: true });
cpSync(join(root, 'dist-web'), join(out, 'app'), { recursive: true });
// 404.html is the not-found page as plain HTML: served at any address, it
// mustn't start the router, which would render that address instead.
const notFound = readFileSync(join(site, 'dist', 'client', 'not-found', 'index.html'), 'utf8')
  .replace(/<script\b(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/g, (tag) => (tag.includes('localStorage.getItem("theme")') ? tag : ''))
  .replace(/<link[^>]+rel="modulepreload"[^>]*>/g, '');
writeFileSync(join(out, '404.html'), notFound);
// Invite links that open the Android app (from 1.8.0): Android checks this
// file before it opens wall-ette.com/app/join/... in the app (App Links).
mkdirSync(join(out, '.well-known'), { recursive: true });
cpSync(join(root, 'android', 'assetlinks.json'), join(out, '.well-known', 'assetlinks.json'));
// And the iPhone app (from 1.13.0, Universal Links): iOS reads this file, by
// way of Apple's servers, when the app is installed or updated.
cpSync(join(root, 'ios', 'apple-app-site-association'), join(out, '.well-known', 'apple-app-site-association'));

// What Google lists inside its own Android libraries: a big text file, linked
// from /open-source (scripts/open-source.py makes both).
cpSync(join(root, 'assets', 'open-source', 'google-android.txt'), join(out, 'open-source', 'google-android.txt'));

// What each page may run, load and send to. Last, because a script's
// fingerprint is of the page as it's served; a page that couldn't work under
// its rules stops the build here.
const pages = giveRules(out);

// What wall-ette.com must have, and old links that must keep working.
const must = [
  ['index.html', 'Wall·ette'],
  ['app/index.html', '/app/assets/'],
  ['privacy/index.html', 'id="delete"'],
  ['terms/index.html', 'Akshat Vora'],
  ['terms/index.html', 'SERNET Financial Services Private Limited'],
  ['contact/index.html', 'tel:+918850490510'],
  ['grievance/index.html', 'Hemu Classic'],
  ['open-source/index.html', 'Permission is hereby granted'],
  ['open-source/google-android.txt', 'Protocol Buffers'],
  ['signin/index.html', 'Welcome back'],
  ['404.html', 'This page isn'],
  ['404.html', '<head><meta http-equiv="Content-Security-Policy"'],
  ['index.html', '<head><meta http-equiv="Content-Security-Policy"'],
  ['app/index.html', '<head><meta http-equiv="Content-Security-Policy"'],
  ['.well-known/assetlinks.json', 'com.wallette.app'],
  ['.well-known/apple-app-site-association', '.com.wallette.app'],
];
for (const [file, text] of must) {
  const path = join(out, file);
  if (!existsSync(path) || !readFileSync(path, 'utf8').includes(text)) {
    console.error(`build-hosting: ${file} is missing or doesn't contain "${text}"`);
    process.exit(1);
  }
}
console.log(`\nhosting/ is ready: the website, the web app at /app, 404.html, and in .well-known/ assetlinks.json and apple-app-site-association. All ${pages} pages say what they may run and ask.`);
