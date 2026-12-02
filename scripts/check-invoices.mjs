#!/usr/bin/env node
/**
 * A business's invoices (from 1.13.0, services/invoices.ts), with no
 * Firestore (check-profile-rules.mjs runs services/invoiceStore.ts against
 * the rules).
 *
 * Checks that:
 *   - a draft is refused, in words, without a client, number, day or amount,
 *     due before it was issued, or with GST or TDS not less than the amount;
 *     what's stored is cleaned, with no empty fields
 *   - an invoice as stored reads back; an odd one reads as open, never paid
 *   - what's owed is what clients are expected to pay (less TDS), the
 *     oldest due first, with what's late; what was paid in a year
 *   - due days in words; the next number in the business's own style
 *   - the entries that may be an invoice's payment: money in after it was
 *     issued, for what was expected or billed, or from the client by name,
 *     not another invoice's, best first
 *   - the CSV, formulas written as text
 *
 * Usage (after `npm ci`): node scripts/check-invoices.mjs
 * Exits with code 1 if any check fails.
 */
import { build } from 'esbuild'; // installed with Vite
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'wallette-invoices-'));
const outfile = join(dir, 'invoices.mjs');
await build({ entryPoints: [join(root, 'services/invoices.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error' });
const I = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let failures = 0, checks = 0;
const eq = (label, actual, expected) => {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) { failures++; console.log(`  FAIL ${label}: got ${a}, expected ${e}`); }
};

// ── Drafts ──
const draft = { client: 'Contoso Ltd', number: 'INV-007', issued: '2026-10-01', due: '2026-10-31', amount: 1_18_000_00, gst: 18_000_00, tds: 10_000_00 };
eq('a good draft', I.invoiceProblem(draft), null);
eq('refusals', [
  I.invoiceProblem({ ...draft, client: '  ' }),
  I.invoiceProblem({ ...draft, number: '' }),
  I.invoiceProblem({ ...draft, issued: '1 Oct' }),
  I.invoiceProblem({ ...draft, due: '2026-09-30' }),
  I.invoiceProblem({ ...draft, amount: 0 }),
  I.invoiceProblem({ ...draft, amount: 10.5 }),
  I.invoiceProblem({ ...draft, amount: 100_000_000_001 }),
  I.invoiceProblem({ ...draft, gst: 1_18_000_00 }),
  I.invoiceProblem({ ...draft, tds: -1 }),
], [
  "Add who it's for.", 'Add its number.', 'Add the day it was issued.', "It can't be due before it was issued.",
  'Add what was billed.', 'Add what was billed.', 'That amount is too big for an invoice here.',
  "The GST is part of the amount, so it's less than it.", "The TDS is taken from the amount, so it's less than it.",
]);
eq('no due day is fine', I.invoiceProblem({ ...draft, due: '' }), null);
eq('stored, cleaned', I.draftToStore({ ...draft, client: '  Contoso   Ltd ', note: '  Design, October ' }),
  { number: 'INV-007', client: 'Contoso Ltd', issued: '2026-10-01', amount: 1_18_000_00, due: '2026-10-31', gst: 18_000_00, tds: 10_000_00, note: 'Design, October' });
eq('no empty fields', I.draftToStore({ client: 'A', number: '1', issued: '2026-10-01', amount: 500, due: '', gst: 0, tds: 0, note: ' ' }),
  { number: '1', client: 'A', issued: '2026-10-01', amount: 500 });
let thrown = null;
try { I.draftToStore({ ...draft, amount: -5 }); } catch (e) { thrown = e.message; }
eq('a bad draft throws its words', thrown, 'Add what was billed.');

// ── Reading ──
const at = { createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z' };
eq('read back', I.asInvoice('a', { ...I.draftToStore(draft), status: 'open', ...at }),
  { id: 'a', number: 'INV-007', client: 'Contoso Ltd', issued: '2026-10-01', amount: 1_18_000_00, status: 'open', ...at, due: '2026-10-31', gst: 18_000_00, tds: 10_000_00 });
eq('paid with no day reads as open', I.asInvoice('b', { number: '2', client: 'B', issued: '2026-10-01', amount: 100, status: 'paid' })?.status, 'open');
eq('received only when paid', 'received' in I.asInvoice('c', { number: '3', client: 'C', issued: '2026-10-01', amount: 100, status: 'open', received: 100 }), false);
eq('no amount, no invoice', I.asInvoice('d', { number: '4', client: 'D', issued: '2026-10-01', status: 'open' }), null);

// ── What's owed ──
const inv = (id, over) => ({ id, number: id, client: 'Client', issued: '2026-09-01', amount: 10_000_00, status: 'open', ...at, ...over });
const list = [
  inv('A-1', { due: '2026-10-15', tds: 1_000_00 }),
  inv('A-2', { due: '2026-12-20' }),
  inv('A-3', { issued: '2026-11-25' }),
  inv('A-4', { status: 'paid', paid: '2026-10-10', received: 9_000_00 }),
  inv('A-5', { status: 'paid', paid: '2026-03-30', received: 5_000_00 }),
  inv('A-6', { status: 'cancelled', due: '2026-09-30' }),
];
const owed = I.owedSummary(list, '2026-12-02');
eq('open ones, oldest due first', owed.open.map(i => i.id), ['A-1', 'A-3', 'A-2']);
eq('owed: what clients are expected to pay', owed.owed, 9_000_00 + 10_000_00 + 10_000_00);
eq('late ones', owed.overdue, { count: 1, amount: 9_000_00 });
eq('paid in a year', [I.paidInYear(list, '2026-04'), I.paidInYear(list, '2025-04')], [{ count: 1, amount: 9_000_00 }, { count: 1, amount: 5_000_00 }]);
eq('due in words', ['2026-12-07', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-20'].map(due => I.dueText({ status: 'open', issued: '2026-11-01', due }, '2026-12-02')),
  ['Due in 5 days', 'Due tomorrow', 'Due today', '1 day late', '12 days late']);
eq('no due day, paid, cancelled', [
  I.dueText({ status: 'open', issued: '2026-11-03' }, '2026-12-02'),
  I.dueText({ status: 'paid', issued: '2026-11-03', paid: '2026-11-20' }, '2026-12-02'),
  I.dueText({ status: 'cancelled', issued: '2026-11-03' }, '2026-12-02'),
], ['Issued 3 Nov', 'Paid 20 Nov', 'Cancelled']);
eq('days between, across a year', I.daysBetween('2026-12-30', '2027-01-02'), 3);

// ── Numbers ──
eq('the first', I.nextNumber([]), 'INV-001');
eq('the next in the same style', I.nextNumber([{ number: 'INV-009', issued: '2026-10-01' }, { number: 'INV-010', issued: '2026-11-01' }]), 'INV-011');
eq('the highest, not the latest', I.nextNumber([{ number: 'WS/26-27/014', issued: '2026-10-01' }, { number: 'WS/26-27/009', issued: '2026-11-01' }]), 'WS/26-27/015');
eq('widths kept, and grown', [I.nextNumber([{ number: '7', issued: '2026-10-01' }]), I.nextNumber([{ number: 'A99', issued: '2026-10-01' }])], ['8', 'A100']);
eq('no digits to follow', I.nextNumber([{ number: 'October', issued: '2026-10-01' }]), 'INV-001');

// ── Paid by which entry ──
{
  const invoice = inv('B-1', { client: 'Contoso Services Pvt Ltd', issued: '2026-10-01', due: '2026-10-31', amount: 1_18_000_00, tds: 10_000_00 });
  const pe = (id, d, p, a, t = 'i') => ({ id, d, p, a, t });
  const entries = [
    pe('exact', '2026-11-02', 'NEFT CONTOSO SERVICES', 1_08_000_00),
    pe('amount', '2026-11-20', 'NEFT 4421 SOMEONE', 1_08_000_00),
    pe('full', '2026-10-25', 'IMPS ACME', 1_18_000_00),
    pe('name', '2026-12-01', 'Contoso part payment', 50_000_00),
    pe('before', '2026-09-20', 'NEFT CONTOSO', 1_08_000_00),
    pe('out', '2026-11-05', 'CONTOSO', 1_08_000_00, 'o'),
    pe('taken', '2026-11-03', 'NEFT CONTOSO', 1_08_000_00),
    pe('rounded', '2026-11-04', 'RTGS', 1_08_000_50),
    pe('services', '2026-11-04', 'Acme Services', 500_00),
  ];
  eq('candidates, best first, nearer the due day first', I.paymentCandidates(invoice, entries, new Set(['taken'])).map(e => e.id), ['exact', 'rounded', 'full', 'amount', 'name']);
  eq('at most so many', I.paymentCandidates(invoice, entries, new Set(), 2).map(e => e.id), ['exact', 'taken']);
}

// ── CSV ──
{
  const { csv, rows } = I.invoicesCsv([inv('=X', { client: '@evil', note: 'Design' }), inv('A-2', { issued: '2026-08-01', status: 'paid', paid: '2026-08-20', received: 10_000_00 })]);
  const lines = csv.split('\n');
  eq('csv: heading', lines[0], '"Number","Client","Issued","Due","Amount (INR)","GST (INR)","TDS (INR)","Status","Paid on","Received (INR)","Note"');
  eq('csv: oldest first, formulas as text', [lines[1].split(',')[0], lines[2].split(',').slice(0, 2)], ['"A-2"', [`"'=X"`, `"'@evil"`]]);
  eq('csv: rows', rows, 2);
}

console.log(failures ? `\n${failures} of ${checks} invoice checks failed` : `\n${checks}/${checks} invoice checks passed`);
process.exit(failures ? 1 : 0);
