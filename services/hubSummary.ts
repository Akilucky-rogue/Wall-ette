/**
 * A Splitz group's summary (3 Dec 2026 review): what the group spent, by
 * person (paid, share, settled and where each stands), by category and by
 * month; and the same as a spreadsheet (CSV) and as a page to print or save
 * as a PDF, in Wall·ette's look (as services/statementReport.ts does for the
 * wallet).
 *
 * Pure (no React, no DOM, no Firestore): scripts/check-hub-summary.mjs runs
 * it on made-up groups and checks that every figure adds up.
 */
import {
  counts, groupDebts, groupNets, groupTitle, memberOf, memberOrder,
  type HubGroup, type HubItem, type MemberId, type Transfer,
} from './hub';
import { BRAND_ICON_SVG } from '../utils/brandIcon';

export interface PersonLine {
  id: MemberId;
  name: string;
  you: boolean;
  /** Took no part in new splits any more. */
  left: boolean;
  /** Expenses they paid for the group. */
  paid: number;
  /** Their share of the group's expenses. */
  share: number;
  /** Confirmed payments they made to settle up, and received. */
  sent: number;
  received: number;
  /** Where they stand: owed to them (positive) or owing (negative). */
  net: number;
}

export interface CategoryLine { category: string; amount: number; count: number }
export interface MonthLine { month: string; amount: number; count: number }

export interface GroupSummary {
  title: string;
  /** The expenses that count (not deleted), and what they came to, in paise. */
  expenses: number;
  spent: number;
  /** Confirmed settlements, and what they came to. */
  settlements: number;
  settled: number;
  /** UPI payments still waiting to be confirmed. */
  pending: number;
  /** First and last day with an expense or settlement ('YYYY-MM-DD'). */
  from: string | null;
  to: string | null;
  byPerson: PersonLine[];
  byCategory: CategoryLine[];
  byMonth: MonthLine[];
  /** Who pays whom to settle the group now. */
  debts: Transfer[];
}

/** After the name of someone who has left. "Former member", whose account is gone (functions/src/hub.ts formerName), says it already. */
export const leftMark = (name: string, left: boolean): string => (left && !/^Former member\b/.test(name) ? ' (left)' : '');

/** No category given. */
export const NO_CATEGORY = 'Other';

export function groupSummary(group: HubGroup, items: readonly HubItem[], uid: string | null): GroupSummary {
  const me = memberOf(group, uid);
  const nets = groupNets(group, items);
  const live = items.filter(i => !i.deleted);
  const expenses = live.filter(i => i.kind === 'expense');
  const settles = items.filter(i => i.kind === 'settle' && counts(i));
  const ids = memberOrder(group);
  const person = new Map<MemberId, PersonLine>(ids.map(id => [id, {
    id, name: group.members[id]?.name ?? 'Someone', you: id === me, left: !!group.members[id]?.left,
    paid: 0, share: 0, sent: 0, received: 0, net: nets[id] ?? 0,
  }]));
  const at = (id: MemberId) => person.get(id);
  const byCategory = new Map<string, CategoryLine>();
  const byMonth = new Map<string, MonthLine>();
  let spent = 0;
  for (const e of expenses) {
    spent += e.amount;
    const p = at(e.paidBy);
    if (p) p.paid += e.amount;
    for (const [id, v] of Object.entries(e.owed ?? {})) { const q = at(id); if (q) q.share += v; }
    const cat = e.category || NO_CATEGORY;
    const c = byCategory.get(cat) ?? { category: cat, amount: 0, count: 0 };
    c.amount += e.amount; c.count++;
    byCategory.set(cat, c);
    const month = e.date.slice(0, 7);
    const m = byMonth.get(month) ?? { month, amount: 0, count: 0 };
    m.amount += e.amount; m.count++;
    byMonth.set(month, m);
  }
  let settled = 0;
  for (const s of settles) {
    settled += s.amount;
    const p = at(s.paidBy); if (p) p.sent += s.amount;
    const q = s.to ? at(s.to) : undefined; if (q) q.received += s.amount;
  }
  const days = live.map(i => i.date).sort();
  return {
    title: groupTitle(group, uid),
    expenses: expenses.length,
    spent,
    settlements: settles.length,
    settled,
    pending: items.filter(i => i.kind === 'settle' && !i.deleted && i.status === 'pending').length,
    from: days[0] ?? null,
    to: days[days.length - 1] ?? null,
    // Members who took part, or still in the group.
    byPerson: [...person.values()].filter(p => !p.left || p.paid || p.share || p.sent || p.received || p.net),
    byCategory: [...byCategory.values()].sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category)),
    byMonth: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)),
    debts: groupDebts(group, items),
  };
}

// ── Words and numbers ────────────────────────────────────────────────────────

/** Paise as the screens show rupees: ₹1,250 or ₹1,250.50. */
export const rupees = (paise: number): string =>
  `${paise < 0 ? '−' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Paise as a plain number for a spreadsheet: 1250.50. */
const plain = (paise: number): string => (paise / 100).toFixed(2);

/** 'YYYY-MM' as "Nov 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}

/** 'YYYY-MM-DD' as "28 Nov 2026". */
export function dayText(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** A spreadsheet cell: quoted when it must be, and never read as a formula. */
function csvCell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Every expense and settlement as a spreadsheet, oldest first: one row each,
 * with each person's share in a column of its own. Deleted ones are left
 * out; UPI payments not yet confirmed say so.
 */
export function groupCsv(group: HubGroup, items: readonly HubItem[]): string {
  const ids = memberOrder(group).filter(id => items.some(i => !i.deleted && (i.paidBy === id || i.to === id || (i.owed?.[id] ?? 0) > 0)) || !group.members[id]?.left);
  const name = (id: MemberId | undefined) => (id ? group.members[id]?.name ?? 'Someone' : '');
  const head = ['Date', 'Type', 'What for', 'Category', 'Amount (INR)', 'Paid by', 'Paid to', ...ids.map(id => `Share: ${name(id)}`), 'Note', 'Status'];
  const rows = items
    .filter(i => !i.deleted)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id.localeCompare(b.id))
    .map(i => [
      i.date,
      i.kind === 'expense' ? (i.repeat ? 'Expense (monthly)' : 'Expense') : 'Settlement',
      i.title,
      i.kind === 'expense' ? i.category || '' : '',
      plain(i.amount),
      name(i.paidBy),
      i.kind === 'settle' ? name(i.to) : '',
      ...ids.map(id => (i.kind === 'expense' && i.owed?.[id] ? plain(i.owed[id]) : '')),
      i.note ?? '',
      i.kind === 'settle' ? (i.status === 'pending' ? 'Not confirmed yet' : i.method === 'upi' ? 'Paid by UPI' : i.method === 'cash' ? 'Paid in cash' : 'Paid') : '',
    ]);
  return [head, ...rows].map(r => r.map(c => csvCell(String(c))).join(',')).join('\r\n') + '\r\n';
}

// ── The page to print ────────────────────────────────────────────────────────

const C = {
  bg: '#F9F3ED', card: '#FFFDFA', ink: '#282C20', mut: '#646859', line: '#EEE7DC',
  sage: '#49693E', rose: '#A24B3B', wallet: '#5B7543', wallet2: '#3E5430', bar: '#8BA37A',
};

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The summary as one HTML page that opens anywhere and prints to PDF: the
 * group's spending on the wallet, where each person stands, who pays whom,
 * by category, by month, and every expense and settlement.
 */
export function groupSummaryHtml(group: HubGroup, items: readonly HubItem[], uid: string | null, now: Date = new Date()): string {
  const s = groupSummary(group, items, uid);
  const name = (id: MemberId) => esc(group.members[id]?.name ?? 'Someone');
  const made = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const span = s.from && s.to ? (s.from === s.to ? dayText(s.from) : `${dayText(s.from)} to ${dayText(s.to)}`) : 'Nothing added yet';
  const people = s.byPerson.filter(p => !p.left || p.share || p.paid);
  const perHead = people.length ? Math.round(s.spent / people.length) : 0;
  const top = Math.max(1, ...s.byCategory.map(c => c.amount));
  const topMonth = Math.max(1, ...s.byMonth.map(m => m.amount));
  const list = items.filter(i => !i.deleted).slice().sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const tone = (n: number) => (n > 0 ? C.sage : n < 0 ? C.rose : C.mut);
  const stands = (n: number) => (n > 0 ? `is owed ${rupees(n)}` : n < 0 ? `owes ${rupees(-n)}` : 'is settled up');

  return `<!DOCTYPE html>
<html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(s.title)}: Splitz summary</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;background:${C.bg};color:${C.ink};font:14px/1.55 Inter,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;-webkit-font-smoothing:antialiased;padding:24px 12px}
  .page{max-width:760px;margin:0 auto}
  header{display:flex;align-items:center;gap:12px;margin:0 4px 20px}
  .logo{width:44px;height:44px;flex:none;display:block}.logo svg{width:100%;height:100%;display:block}
  h1{font:700 24px/1.1 Manrope,Inter,system-ui,sans-serif;margin:0;letter-spacing:-.02em}
  .meta{color:${C.mut};font-size:12px}
  .label{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:${C.mut};margin:0 0 12px}
  .wallet{position:relative;isolation:isolate;color:#FBFAF6;background:linear-gradient(155deg,${C.wallet} 0%,${C.wallet2} 100%);border-radius:30px;padding:24px 24px 20px;overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .wallet::after{content:'';position:absolute;inset:7px;border-radius:22px;border:1.5px dashed rgb(255 255 255/.24);pointer-events:none}
  .wallet .wl{font-size:12px;font-weight:500;color:rgb(251 250 246/.85);margin:0}
  .wallet .fig{font:600 40px/1 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;margin:16px 0 0}
  .pockets{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:18px}
  .pocket{background:rgb(0 0 0/.16);border-radius:20px;padding:12px 14px}
  .pocket p{margin:0}.pocket .pl{font-size:11px;font-weight:500;color:rgb(251 250 246/.85)}
  .pocket .pv{font:600 22px/1.2 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;margin-top:4px}
  .card{background:${C.card};border-radius:28px;padding:20px;margin-top:16px;box-shadow:0 0 0 1px rgb(62 52 40/.035),0 1px 2px rgb(62 52 40/.06),0 10px 24px -12px rgb(62 52 40/.22);break-inside:avoid;page-break-inside:avoid}
  .grid2{display:grid;grid-template-columns:1fr;gap:0 16px}
  @media(min-width:700px){.grid2{grid-template-columns:1fr 1fr}}
  table{width:100%;border-collapse:collapse;font-size:13px}
  th{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:${C.mut};text-align:left;padding:0 6px 8px}
  td{padding:8px 6px;border-top:1px solid ${C.line};vertical-align:top;overflow-wrap:anywhere}
  th.num,td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .mut{color:${C.mut}}.small{font-size:11px}
  .rank{list-style:none;margin:0;padding:0}
  .rank li{margin:0 0 12px}.rank .top{display:flex;justify-content:space-between;gap:12px;font-weight:600}
  .rank .bar{height:8px;border-radius:4px;background:${C.line};margin-top:6px;overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .rank .bar i{display:block;height:100%;border-radius:4px;background:${C.bar}}
  .rank .note{font-size:11px;color:${C.mut};margin-top:2px}
  .debts{list-style:none;margin:0;padding:0}.debts li{padding:8px 0;border-top:1px solid ${C.line};display:flex;justify-content:space-between;gap:12px}
  .debts li:first-child{border-top:none;padding-top:0}
  footer{margin:28px 4px 8px;text-align:center;color:#B9B7B2;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.1em}
  @media(max-width:520px){.wide{display:none}.card{padding:18px 16px}.wallet{padding:22px 20px 18px}}
  @media print{body{background:#fff;padding:0}.card{box-shadow:none;border:1px solid ${C.line}}@page{margin:14mm}}
</style></head><body><div class="page">

  <header>
    <span class="logo" aria-hidden="true">${BRAND_ICON_SVG}</span>
    <div><h1>${esc(s.title)}</h1>
    <div class="meta">Splitz summary · ${esc(span)} · made ${esc(made)}</div></div>
  </header>

  <section class="wallet" aria-label="The group's spending">
    <p class="wl">The group spent</p>
    <p class="fig">${esc(rupees(s.spent))}</p>
    <div class="pockets">
      <div class="pocket"><p class="pl">Expenses</p><p class="pv">${s.expenses}</p></div>
      <div class="pocket"><p class="pl">A person, on average</p><p class="pv">${esc(rupees(perHead))}</p></div>
      <div class="pocket"><p class="pl">Settled up so far</p><p class="pv">${esc(rupees(s.settled))}</p></div>
    </div>
  </section>

  <section class="card">
    <p class="label">Where each person stands</p>
    <table>
      <thead><tr><th>Person</th><th class="num">Paid</th><th class="num">Share</th><th class="num wide">Settled</th><th class="num">Balance</th></tr></thead>
      <tbody>${s.byPerson.map(p => `
        <tr><td>${esc(p.name)}${p.you ? ' <span class="mut small">(you)</span>' : ''}${leftMark(p.name, p.left) && ' <span class="mut small">(left)</span>'}</td>
        <td class="num">${esc(rupees(p.paid))}</td><td class="num">${esc(rupees(p.share))}</td>
        <td class="num wide">${p.sent || p.received ? esc(`${p.sent ? `paid ${rupees(p.sent)}` : ''}${p.sent && p.received ? ', ' : ''}${p.received ? `got ${rupees(p.received)}` : ''}`) : '–'}</td>
        <td class="num" style="color:${tone(p.net)};font-weight:600">${esc(stands(p.net))}</td></tr>`).join('')}
      </tbody>
    </table>
  </section>

  <section class="card">
    <p class="label">To settle up</p>
    ${s.debts.length ? `<ul class="debts">${s.debts.map(t => `<li><span>${name(t.from)} pays ${name(t.to)}</span><b style="font-variant-numeric:tabular-nums">${esc(rupees(t.amount))}</b></li>`).join('')}</ul>`
      : '<p class="mut" style="margin:0">Everyone is settled up.</p>'}
    ${s.pending ? `<p class="mut small" style="margin:10px 0 0">${s.pending} UPI ${s.pending === 1 ? 'payment is' : 'payments are'} waiting to be confirmed and not counted yet.</p>` : ''}
  </section>

  <div class="grid2">
    <section class="card">
      <p class="label">By category</p>
      ${s.byCategory.length ? `<ul class="rank">${s.byCategory.map(c => `<li><div class="top"><span>${esc(c.category)}</span><span style="font-variant-numeric:tabular-nums">${esc(rupees(c.amount))}</span></div><div class="bar"><i style="width:${Math.max(2, Math.round((c.amount / top) * 100))}%"></i></div><div class="note">${c.count} ${c.count === 1 ? 'expense' : 'expenses'} · ${s.spent ? Math.round((c.amount / s.spent) * 100) : 0}%</div></li>`).join('')}</ul>`
        : '<p class="mut" style="margin:0">No expenses yet.</p>'}
    </section>
    <section class="card">
      <p class="label">By month</p>
      ${s.byMonth.length ? `<ul class="rank">${s.byMonth.map(m => `<li><div class="top"><span>${esc(monthLabel(m.month))}</span><span style="font-variant-numeric:tabular-nums">${esc(rupees(m.amount))}</span></div><div class="bar"><i style="width:${Math.max(2, Math.round((m.amount / topMonth) * 100))}%"></i></div><div class="note">${m.count} ${m.count === 1 ? 'expense' : 'expenses'}</div></li>`).join('')}</ul>`
        : '<p class="mut" style="margin:0">No expenses yet.</p>'}
    </section>
  </div>

  <section class="card">
    <p class="label">Every expense and settlement</p>
    ${list.length ? `<table>
      <thead><tr><th>Date</th><th>What</th><th class="wide">Paid by</th><th class="num">Amount</th></tr></thead>
      <tbody>${list.map(i => `
        <tr><td class="small" style="white-space:nowrap">${esc(dayText(i.date))}</td>
        <td>${i.kind === 'expense'
          ? `${esc(i.title)}${i.category ? ` <span class="mut small">· ${esc(i.category)}</span>` : ''}${i.repeat ? ' <span class="mut small">· every month</span>' : ''}<div class="mut small">${Object.entries(i.owed ?? {}).map(([id, v]) => `${name(id)} ${esc(rupees(v))}`).join(', ')}</div>`
          : `${name(i.paidBy)} paid ${name(i.to ?? '')}${i.status === 'pending' ? ' <span class="mut small">· not confirmed yet</span>' : ''}`}</td>
        <td class="wide">${name(i.paidBy)}</td>
        <td class="num">${esc(rupees(i.amount))}</td></tr>`).join('')}
      </tbody>
    </table>` : '<p class="mut" style="margin:0">Nothing added yet.</p>'}
  </section>

  <footer>Made with Wall·ette · wall-ette.com</footer>
</div></body></html>`;
}
