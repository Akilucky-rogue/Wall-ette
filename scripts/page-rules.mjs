/**
 * What a page of wall-ette.com may run, load and send to (from 1.15.2): its
 * Content-Security-Policy, written into every page of the website and the web
 * app as the site is built (scripts/build-hosting.mjs). If a script that isn't
 * ours ever got into a page, the browser wouldn't run it, and a page can't
 * quietly send what it knows to an address that isn't on the list (it could
 * still take the person there).
 *
 * It's in the page, not in a header, because each page of the website has a
 * script of its own (the page's data), allowed here by its fingerprint. What
 * every address shares is in firebase.json's headers: who may show our pages
 * inside theirs (nobody else), and so on. A browser holds a page to both.
 *
 * To let a page ask somewhere new, add the address here;
 * scripts/check-headers.mjs compares the lists with the code that asks. Left
 * out on purpose: google.com's tiny picture, which Firestore's code asks for
 * when it can't connect, and the address where Google's script tells Google
 * about itself; nothing depends on either. The phone apps have no such rules:
 * they carry their own files.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SELF = "'self'";
/** What opens Google's and Apple's sign-in windows (Firebase loads it), and the hidden page of ours that hears back from them. */
const GOOGLE_SCRIPT = 'https://apis.google.com';
const SIGN_IN_PAGES = 'https://wall-ette.com';
/** Firebase Authentication, and Firestore: the wallet, and what the website's forms send. */
const SIGN_IN = ['https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com'];
const DATABASE = 'https://firestore.googleapis.com';
/** The web app's alone: our own server (functions/), and exchange rates (context/WalletContext.tsx). */
const SERVER = 'https://asia-south1-wall-e-7a113.cloudfunctions.net';
const RATES = 'https://api.exchangerate-api.com';

/** The script in a statement opened to print. The new tab lives by the rules of the page that opened it, so they name it. */
export const PRINT_SCRIPT = /PRINT_SCRIPT = '([^']+)'/.exec(readFileSync(join(root, 'utils', 'printPage.ts'), 'utf8'))?.[1] ?? '';
if (!PRINT_SCRIPT) throw new Error('page-rules: no PRINT_SCRIPT in utils/printPage.ts');

const SCRIPT = /<script\b((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]*?)<\/script>/gi;
const TAG = /<[a-z][^\s>/]*(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const attribute = (attributes, name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(` ${attributes}`)?.slice(1).find(v => v !== undefined);
/** A type that browsers run; anything else is data (facts for search engines). */
const runs = type => !type || /^(module|importmap|speculationrules|(text|application)\/(x-)?(java|ecma)script)$/i.test(type.trim());

/** A script's fingerprint. Browsers read every line's end as \n, however the file was saved, so a build on Windows gives the same. */
const fingerprint = text => `'sha256-${createHash('sha256').update(text.replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`;

/** The scripts written in the page itself that run. */
const scriptsIn = html => [...html.matchAll(SCRIPT)].filter(([, a]) => attribute(a, 'src') === undefined && runs(attribute(a, 'type'))).map(([, , text]) => text);

/** A page's rules. `app`: a page of the web app's, not the website's. */
export function rulesFor(html, { app = false } = {}) {
  const own = [...new Set([...scriptsIn(html), ...(app ? [PRINT_SCRIPT] : [])].map(fingerprint))];
  const rules = {
    'default-src': [SELF],
    'script-src': [SELF, GOOGLE_SCRIPT, ...own],
    // The pages set sizes and colours of their own as they're drawn.
    'style-src': [SELF, "'unsafe-inline'"],
    'img-src': [SELF, 'data:'],
    'font-src': [SELF, 'data:'],
    'connect-src': [SELF, ...SIGN_IN, DATABASE, ...(app ? [SERVER, RATES] : [])],
    'frame-src': [SIGN_IN_PAGES],
    // What reads a PDF statement.
    ...(app ? { 'worker-src': [SELF] } : {}),
  };
  return Object.entries(rules).map(([what, where]) => `${what} ${where.join(' ')}`).join('; ');
}

/** The page with its rules, first of all in its head: a script before them would run whatever they say. Throws if it couldn't work under them. */
export function withRules(html, options) {
  if (/<meta[^>]+Content-Security-Policy/i.test(html)) throw new Error('it has rules already');
  const outside = [...html.matchAll(SCRIPT)].map(([, a]) => attribute(a, 'src')).filter(src => src && /^(https?:)?\/\//i.test(src));
  if (outside.length) throw new Error(`a script from ${new URL(outside[0], 'https://wall-ette.com').host}: our pages load scripts only from us`);
  for (const [tag] of html.replace(SCRIPT, '').matchAll(TAG)) {
    const handler = /\son([a-z]+)\s*=/i.exec(tag.replace(/=\s*("[^"]*"|'[^']*')/g, '=""'));
    if (handler) throw new Error(`a script in an on${handler[1]}: browsers won't run it under these rules (${tag.slice(0, 80)})`);
    if (/\s(href|src|action|formaction)\s*=\s*["']?\s*javascript:/i.test(tag)) throw new Error(`a javascript: link, which browsers won't follow under these rules (${tag.slice(0, 80)})`);
  }
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (!head) throw new Error('no <head>');
  const at = head.index + head[0].length;
  return `${html.slice(0, at)}<meta http-equiv="Content-Security-Policy" content="${rulesFor(html, options)}">${html.slice(at)}`;
}

/** Gives every page in a built site its rules: the web app's under app/, the website's to the rest. Says how many. */
export function giveRules(folder) {
  const pages = readdirSync(folder, { recursive: true }).map(f => String(f).replace(/\\/g, '/')).filter(f => f.endsWith('.html')).sort();
  for (const page of pages) {
    const path = join(folder, page);
    try {
      writeFileSync(path, withRules(readFileSync(path, 'utf8'), { app: page.startsWith('app/') }));
    } catch (e) {
      throw new Error(`${page}: ${e.message}`);
    }
  }
  return pages.length;
}
