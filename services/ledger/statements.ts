// ═══════════════════════════════════════════════════════════════
// STATEMENTS — Cash Flow, Budget and Net Worth on paper (1.15.0)
// ═══════════════════════════════════════════════════════════════
//
// The owner's print designs: one self-contained page each, in plain ink
// for printing (black and greys, Wall·ette's green only on the name and the
// rule under the title), with a status for every line (Confirmed,
// Reconciled, Estimated, Provisional [P], Stale), notes for what awaits
// evidence, and a footer saying how it's counted. The numbers are the
// screens' own (reports.ts and budget.ts): these only lay them out.
//
// Pure (no React, no DOM): the check scripts build each from made-up books.

import type { CashFlowReport, LineStatus, MixSlice, NetWorthReport, ReportLine, WorthBridge } from './reports';
import { worthChange } from './reports';
import type { BudgetAlert, BudgetReport, BudgetRow } from './budget';
import { leftInWords, type LeftSum } from './left';

export interface StatementMeta {
  /** Whose: "Sample household". */
  who: string;
  /** Which view: Personal, Business, HUF, Family. */
  view: string;
  /** The period or day it covers: "1–30 November 2026", "As of 30 November 2026". */
  period: string;
  /** "Data through 30 Nov 2026"; left out when it's the period itself. */
  through?: string;
  /** "3 Dec 2026, 14:10". */
  generated: string;
  /** The month is closed, reopened or revised (Budget's and the others' line under the period). */
  monthState?: string;
}

export interface Formatting {
  /** A whole amount in the currency shown, grouped, no symbol: "1,85,000", "−12,000". */
  num: (n: number) => string;
  /** With the symbol: "₹1,85,000". */
  money: (n: number) => string;
  /** The column's currency: "₹". */
  symbol: string;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const signed = (f: Formatting, n: number) => (n > 0 ? `+${f.num(n)}` : f.num(n));
const pct1 = (x: number) => `${(Math.round(x * 1000) / 10).toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** A status as the statements print it. */
export const STATUS_WORD: Readonly<Record<LineStatus | 'stale', string>> = {
  reconciled: 'Reconciled', confirmed: 'Confirmed', estimated: 'Estimated', provisional: 'Provisional [P]', stale: 'Stale',
};
const RANK: Readonly<Record<LineStatus, number>> = { reconciled: 0, confirmed: 1, estimated: 2, provisional: 3 };
/** The weakest of some lines' statuses (one Provisional makes the whole Provisional). */
export const weakest = (lines: readonly Pick<ReportLine, 'status'>[]): LineStatus =>
  lines.reduce<LineStatus>((w, l) => (RANK[l.status] > RANK[w] ? l.status : w), 'reconciled');

/** "Housing & Utilities" → "Housing and Utilities", as the designs print group names. */
const words = (label: string) => label.replace(/\s*&\s*/g, ' and ');

const CSS = `
@page { size: A4; margin: 16mm 16mm 18mm; @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 9pt Inter, system-ui, sans-serif; color: #555; } }
* { box-sizing: border-box; }
body { margin: 0; color: #1a1a18; background: #fff; font: 10pt/1.45 Inter, "Segoe UI", system-ui, -apple-system, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { max-width: 182mm; margin: 0 auto; padding: 24px 0 32px; }
header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; padding-bottom: 8px; border-bottom: 2.5px solid #2f5d34; }
.brand { font-size: 8.5pt; letter-spacing: .12em; color: #2f5d34; font-weight: 600; }
h1 { margin: 2px 0 0; font-size: 18pt; line-height: 1.15; font-weight: 700; }
.meta { text-align: right; font-size: 9pt; color: #444; line-height: 1.5; }
p.lead { margin: 14px 0 10px; font-size: 11pt; line-height: 1.5; }
table { width: 100%; border-collapse: collapse; margin-top: 12px; font-variant-numeric: tabular-nums; }
th { text-align: left; font-weight: 600; font-size: 9pt; padding: 6px 6px; border-bottom: 1px solid #ccc; }
td { padding: 4.5px 6px; border-bottom: 1px solid #e6e6e6; vertical-align: top; }
td.n, th.n { text-align: right; white-space: nowrap; }
td.st { white-space: nowrap; color: #333; }
tr.sec td { font-weight: 700; border-bottom: 1.5px solid #1a1a18; padding-top: 8px; }
tr.tot td { font-weight: 700; border-top: 1.5px solid #1a1a18; border-bottom: 1.5px solid #1a1a18; }
tr.sub td:first-child { padding-left: 18px; }
.box { border: 1px solid #bbb; padding: 9px 12px; margin-top: 14px; font-size: 9pt; line-height: 1.5; }
.boxes { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.boxes .box { margin-top: 14px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 14px; }
.two h2, .box b.h { font-size: 10pt; margin: 0 0 4px; }
h2 { font-size: 10.5pt; margin: 0 0 4px; }
.muted { color: #555; font-size: 9pt; }
.bar { display: inline-block; position: relative; width: 120px; height: 10px; border: 1px solid #555; vertical-align: middle; }
.bar i { position: absolute; left: 0; top: 0; bottom: 0; }
.bar b { position: absolute; top: -3px; bottom: -3px; width: 2px; background: #1a1a18; }
.mix { display: flex; height: 16px; border: 1px solid #555; margin: 4px 0 6px; }
.mix span { display: block; height: 100%; }
footer { display: flex; justify-content: space-between; gap: 16px; margin-top: 28px; padding-top: 8px; border-top: 1px solid #bbb; font-size: 8.5pt; color: #444; line-height: 1.5; }
footer .pg { white-space: nowrap; }
@media print { .page { padding: 0; } footer .pg { display: none; } }
`;

function frame(title: string, m: StatementMeta, body: string, foot: string): string {
  const meta = [
    `${esc(m.who)} · ${esc(m.view)}`,
    `${esc(m.period)}${m.monthState ? ` · ${esc(m.monthState)}` : ''}`,
    `${m.through ? `${esc(m.through)} · ` : ''}Generated ${esc(m.generated)}`,
  ];
  return `<!doctype html>
<html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(m.period)}</title><style>${CSS}</style></head>
<body><div class="page">
<header><div><div class="brand">WALL·ETTE</div><h1>${esc(title)}</h1></div><div class="meta">${meta.join('<br>')}</div></header>
${body}
<footer><div>${foot}</div><div class="pg">Page 1 of 1</div></footer>
</div></body></html>`;
}

const row = (cls: string, cells: string[]) => `<tr${cls ? ` class="${cls}"` : ''}>${cells.join('')}</tr>`;
const td = (s: string, cls = '') => `<td${cls ? ` class="${cls}"` : ''}>${s}</td>`;

// ── Cash Flow ───────────────────────────────────────────────────────────────

export interface CashFlowPaper {
  cf: CashFlowReport;
  /** Whether the closing ties to each account's statement: true, false, or null with none in the month. */
  tiesToStatements: boolean | null;
  /** What awaits evidence, item by item: "LIC of India credit ₹3,036 on 16 Nov (insurer's letter awaited)". */
  awaiting: string[];
  /** The days as the statement prints them: "1 Nov 2026", "30 Nov 2026". */
  fromDay: string;
  toDay: string;
}

const listOf = (lines: ReportLine[], f: Formatting) =>
  lines.map(l => `${esc(l.label)} ${f.money(Math.abs(l.amount))}`).join(', ');

/** The Cash Flow Statement (sections 1 to 8, the opening and closing, note A). */
export function cashFlowStatementHtml(p: CashFlowPaper, m: StatementMeta, f: Formatting): string {
  const cf = p.cf;
  const rows: string[] = [];
  const line = (l: ReportLine) => row('sub', [td(esc(words(l.label))), td(f.num(l.amount), 'n'), td(STATUS_WORD[l.status], 'st')]);
  rows.push(row('sec', [td('1. Money in'), td(f.num(cf.moneyIn.total), 'n'), td('')]));
  cf.moneyIn.lines.forEach(l => rows.push(line(l)));
  if (cf.moneyIn.lines.length === 0) rows.push(row('sub', [td('Nothing came in'), td(f.num(0), 'n'), td('')]));
  rows.push(row('sec', [td('2. Spending'), td(f.num(cf.spending.total), 'n'), td('')]));
  cf.spending.lines.forEach(l => rows.push(line(l)));
  if (cf.spending.lines.length === 0) rows.push(row('sub', [td('Nothing spent'), td(f.num(0), 'n'), td('')]));
  rows.push(row('sec', [td(`3. Surplus (1 − 2)${cf.savingsRate !== null ? ` · savings rate ${pct1(cf.savingsRate)}` : ''}`), td(f.num(cf.surplus), 'n'), td('')]));
  const section = (n: number, name: string, lines: ReportLine[], total: number) => {
    if (total === 0 && lines.length === 0) { rows.push(row('', [td(`${n}. ${name}: none`), td(f.num(0), 'n'), td('')])); return; }
    rows.push(row('', [td(`${n}. ${name}${lines.length ? `: ${listOf(lines, f)}` : ''}`), td(signed(f, total), 'n'), td(lines.length ? STATUS_WORD[weakest(lines)] : '', 'st')]));
  };
  section(4, 'Investing', p.cf.investing.lines, cf.investing.total);
  section(5, 'Lending', p.cf.lending.lines, cf.lending.total);
  const loans = cf.financing.lines.filter(l => l.key !== 'card');
  const card = cf.financing.lines.find(l => l.key === 'card');
  section(6, 'Financing', loans, loans.reduce((s, l) => s + l.amount, 0));
  if (card) {
    rows.push(row('sub', [
      td(`Card balance change (swipes ${f.money(cf.financing.swipes)} − bills paid ${f.money(cf.financing.billsPaid)})`),
      td(signed(f, card.amount), 'n'), td(STATUS_WORD[card.status], 'st'),
    ]));
  }
  const waiting = p.awaiting.length;
  rows.push(row('', [
    td(`7. Awaiting evidence${waiting ? ` (${waiting} ${waiting === 1 ? 'item' : 'items'}, see note A)` : ''}`),
    td(signed(f, cf.awaiting.total), 'n'), td(cf.awaiting.total !== 0 || waiting ? STATUS_WORD.provisional : STATUS_WORD.confirmed, 'st'),
  ]));
  if (cf.added !== 0) rows.push(row('', [td('Balances added (an opening balance, cash counted)'), td(signed(f, cf.added), 'n'), td('Confirmed', 'st')]));
  rows.push(row('tot', [
    td(`8. Net change in cash and bank (3 + 4 + 5 + 6 + 7${cf.added !== 0 ? ' + balances added' : ''})`),
    td(signed(f, cf.netCash), 'n'), td(cf.provisional ? STATUS_WORD.provisional : 'Confirmed', 'st'),
  ]));
  rows.push(row('sub', [td(`Opening cash and bank, ${esc(p.fromDay)}`), td(f.num(cf.opening), 'n'), td('')]));
  rows.push(row('sub', [
    td(`Closing cash and bank, ${esc(p.toDay)}`), td(f.num(cf.closing), 'n'),
    td(p.tiesToStatements === null ? 'No statement in the month' : `Ties to statements: ${p.tiesToStatements ? 'Yes' : 'No'}`, 'st'),
  ]));
  const notes = [
    waiting ? `<div class="box"><b>Note A · Awaiting evidence.</b> ${p.awaiting.map(esc).join('; ')}. Until sorted, unsorted money counts as neither income nor spending.</div>` : '',
    cf.ties ? '' : `<div class="box"><b>Check.</b> The sections don't add up to the change in cash and bank (${signed(f, cf.closing - cf.opening)}).</div>`,
  ].join('');
  const body = `<table><thead><tr><th>Line</th><th class="n">${esc(f.symbol)}</th><th>Status</th></tr></thead><tbody>${rows.join('')}</tbody></table>${notes}`;
  return frame('Cash Flow Statement', m, body,
    'Status: Confirmed · Reconciled (provider evidence) · Estimated · Provisional [P] · Stale. Card spending counts on the swipe date; refunds reduce their group. Generated by Wall·ette from the entries and statements you added. Not a bank statement or investment advice.');
}

// ── Budget ──────────────────────────────────────────────────────────────────

export interface BudgetPaper {
  report: BudgetReport;
  /** Cash Flow's line 2, to check against. */
  spending: number;
  /** What's left, as the screen says it (left.ts), and its first day when that isn't the month's; null when it isn't shown. */
  left: { title: string; sum: LeftSum; since?: string } | null;
  alerts: BudgetAlert[];
  /** Unsorted money in the month: in no budget. */
  unsorted: { count: number; amount: number };
  /** "November". */
  monthName: string;
  /** The month is over: Within and Over, not On track. */
  over: boolean;
}

const RESULT: Readonly<Record<BudgetRow['state'], string>> = { 'on-track': 'On track', 'watch': 'Watch', 'over': 'Over', 'within': 'Within', 'paid': 'Paid', 'due': 'Due' };

/** The Budget Report: each group against its limit, the totals checked against Cash Flow, what's left, the alerts. */
export function budgetReportHtml(p: BudgetPaper, m: StatementMeta, f: Formatting): string {
  const r = p.report;
  const all = [...r.rows, ...r.fixed];
  const overRows = all.filter(x => x.state === 'over');
  const overBy = r.spent - r.budgeted;
  const n = (k: number) => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'][k] ?? String(k);
  const lead = r.count === 0
    ? `No limits were set for ${esc(p.monthName)}. Spending was ${f.money(p.spending)}.`
    : `Spending against budget was <b>${f.money(r.spent)} of ${f.money(r.budgeted)} (${pct1(r.budgeted > 0 ? r.spent / r.budgeted : 0)})</b>${overBy > 0 ? `, over by ${f.money(overBy)}` : `, ${f.money(-overBy)} under`}. `
      + `${n(r.within)} of ${n(r.count).toLowerCase()} ${r.count === 1 ? 'group' : 'groups'} stayed within ${r.count === 1 ? 'its' : 'their'} limit`
      + (overRows.length ? `; ${overRows.map(x => esc(words(x.label))).join(' and ')} went over.` : '.');
  const bar = (x: BudgetRow) => {
    const scale = 1.25;
    const fill = x.fixed ? '#999' : x.state === 'over' ? '#1a1a18' : '#555';
    return `<span class="bar"><i style="width:${(Math.min(x.used, scale) / scale) * 100}%;background:${fill}"></i><b style="left:${(1 / scale) * 100}%"></b></span>`;
  };
  const result = (x: BudgetRow) => (x.state === 'over' && x.over > 0 ? `<b>Over by ${f.num(x.over)}</b>` : x.state === 'over' ? '<b>Over the pace</b>' : RESULT[x.state]);
  const rows = all.map(x => row('', [
    td(`${esc(words(x.label))}${x.fixed ? ' (fixed)' : ''}`), td(bar(x)), td(f.num(x.limit), 'n'), td(f.num(x.actual), 'n'),
    td(`${Math.round(x.used * 100)}%`, 'n'), td(result(x)),
  ]));
  rows.push(row('tot', [td('Total budgeted'), td(''), td(f.num(r.budgeted), 'n'), td(f.num(r.spent), 'n'), td(r.budgeted > 0 ? pct1(r.spent / r.budgeted) : '', 'n'), td(overBy > 0 ? `Over by ${f.num(overBy)}` : 'Within')]));
  for (const nb of r.notBudgeted) rows.push(row('', [td(`Not budgeted: ${esc(words(nb.label))}`), td(''), td(''), td(f.num(nb.amount), 'n'), td(''), td('')]));
  const total = r.spent + r.notBudgetedTotal;
  const check = Math.abs(total - p.spending) < 0.5;
  rows.push(row('tot', [td('Total spending (matches Cash Flow line 2)'), td(''), td(''), td(f.num(total), 'n'), td(''), td(`Check: ${check ? 'Yes' : 'No'}`)]));
  const alerts = p.alerts.length
    ? p.alerts.map(a => `${esc(a.date.slice(8, 10).replace(/^0/, ''))} ${esc(p.monthName.slice(0, 3))}: ${esc(words(a.label))} ${a.kind === 'over' ? 'over its limit' : `at 90% with ${a.daysLeft} ${a.daysLeft === 1 ? 'day' : 'days'} left`}.`).join(' ')
    : 'None.';
  const body = `<p class="lead">${lead}</p>
<table><thead><tr><th>Group</th><th>Used (line = limit)</th><th class="n">Limit ${esc(f.symbol)}</th><th class="n">Actual ${esc(f.symbol)}</th><th class="n">Used</th><th>Result</th></tr></thead><tbody>${rows.join('')}</tbody></table>
<div class="boxes">${p.left ? `<div class="box"><b class="h">${esc(p.left.title)}: ${p.left.sum.left < 0 ? `${f.money(-p.left.sum.left)} over` : f.money(p.left.sum.left)}</b><br>${esc(leftInWords(p.left.sum, f.money, p.left.since))}. An estimate from entries, not a bank balance.</div>
` : ''}<div class="box"><b class="h">Alerts in ${esc(p.monthName)}</b><br>${alerts}</div></div>
${p.unsorted.count ? `<div class="box"><b>Not included.</b> ${f.money(p.unsorted.amount)} in ${p.unsorted.count} unsorted ${p.unsorted.count === 1 ? 'entry' : 'entries'} (see the Cash Flow Statement's note A) ${p.unsorted.count === 1 ? 'is' : 'are'} in no budget until sorted. The report is Provisional [P] until then.</div>` : ''}`;
  return frame('Budget Report', m, body,
    'Limits set by you; suggestions use the middle of the last three months. Card spending counts on the swipe date; refunds reduce their group. Generated by Wall·ette from the entries and statements you added. Not a bank statement or investment advice.');
}

// ── Net Worth ───────────────────────────────────────────────────────────────

export interface NetWorthPaper {
  nw: NetWorthReport;
  bridge: WorthBridge;
  mix: MixSlice[];
  trend: { month: string; total: number }[];
  /** How many items await evidence (Cash Flow's note A). */
  awaitingCount: number;
  /** "November". */
  monthName: string;
  /** A day as printed: "30 Nov 2026". */
  day: (d: string) => string;
  /** Compact for the trend's ends: "2.31 Cr". */
  compact: (n: number) => string;
}

const BASIS: Readonly<Record<string, string>> = { 'Statement': 'Statement', 'Your value': 'Your estimate', 'Cost': 'At cost', 'Ledger': 'Ledger' };
const basisOf = (key: string, basis: string) =>
  key === 'Cash and bank' ? 'Ties to statements' : basis.split(', ').map(b => BASIS[b] ?? b).join(', ');

/** The Net Worth Statement: each line with its day, basis and status; how it changed; the mix; the year. */
export function netWorthStatementHtml(p: NetWorthPaper, m: StatementMeta, f: Formatting): string {
  const { nw, bridge: b } = p;
  const change = worthChange(b);
  const gains = b.realised + b.unrealised;
  const lead = `Net worth is <b>${f.money(nw.total)}</b>${nw.provisional ? ' [P]' : ''}, ${change >= 0 ? 'up' : 'down'} ${f.money(Math.abs(change))} in ${esc(p.monthName)}: `
    + `${f.money(Math.abs(b.surplus))} ${b.surplus >= 0 ? 'saved' : 'more spent than came in'}${gains !== 0 ? ` and ${f.money(Math.abs(gains))} in ${gains > 0 ? 'gains' : 'losses'}` : ''}.`
    + (b.added !== 0 ? ` Not counted: ${b.added > 0 ? '+' : '−'}${f.money(Math.abs(b.added))} of balances added.` : '');
  const rows: string[] = [];
  rows.push(row('sec', [td('Assets'), td(f.num(nw.assets.total), 'n'), td(''), td(''), td('')]));
  for (const l of nw.assets.lines) rows.push(row('sub', [td(esc(l.label)), td(f.num(l.amount), 'n'), td(l.asOf ? esc(p.day(l.asOf)) : ''), td(esc(basisOf(l.key, l.basis))), td(STATUS_WORD[l.status], 'st')]));
  if (nw.liabilities.lines.length) {
    rows.push(row('sec', [td('Liabilities'), td(f.num(-nw.liabilities.total), 'n'), td(''), td(''), td('')]));
    for (const l of nw.liabilities.lines) rows.push(row('sub', [td(esc(l.label)), td(f.num(l.amount), 'n'), td(l.asOf ? esc(p.day(l.asOf)) : ''), td(esc(basisOf(l.key, l.basis))), td(STATUS_WORD[l.status], 'st')]));
  }
  if (nw.awaiting !== 0 || p.awaitingCount) {
    rows.push(row('sec', [td(`Awaiting evidence${p.awaitingCount ? ` (${p.awaitingCount} ${p.awaitingCount === 1 ? 'item' : 'items'})` : ''}`), td(signed(f, nw.awaiting), 'n'), td(esc(p.day(nw.asOf))), td('Cash Flow note A'), td(STATUS_WORD.provisional, 'st')]));
  }
  // The whole is as sure as its parts: Provisional with anything awaiting evidence, mixed with an estimate or a stale value.
  const mixed = [...nw.assets.lines, ...nw.liabilities.lines].some(l => l.status === 'estimated' || l.status === 'stale');
  rows.push(row('tot', [td('Net worth'), td(f.num(nw.total), 'n'), td(esc(p.day(nw.asOf))), td(''), td(nw.provisional ? STATUS_WORD.provisional : mixed ? 'Includes estimates' : 'Confirmed', 'st')]));
  const bridge = [
    row('', [td(`Net worth, ${esc(p.day(dayBefore(b.from)))}`), td(f.num(b.opening), 'n')]),
    row('', [td('+ Surplus (Cash Flow line 3)'), td(f.num(b.surplus), 'n')]),
    row('', [td('+ Market gains and your values (unrealised)'), td(f.num(b.unrealised), 'n')]),
    row('', [td('+ Realised gains and balances added'), td(f.num(b.realised + b.added), 'n')]),
    row('tot', [td(`Net worth, ${esc(p.day(b.to))}`), td(f.num(b.closing), 'n')]),
  ].join('');
  const greys = ['#1a1a18', '#666', '#aaa', '#fff', '#ddd'];
  const mix = p.mix.length
    ? `<div class="mix">${p.mix.map((x, i) => `<span style="width:${x.share * 100}%;background:${greys[i % greys.length]}"></span>`).join('')}</div>
<div class="muted">${p.mix.map((x, i) => `${esc(x.label)} ${pct1(x.share)} (${['black', 'dark grey', 'light grey', 'white', 'pale grey'][i % 5]})`).join(' · ')}</div>`
    : '<div class="muted">Nothing owned yet.</div>';
  const trend = sparkline(p.trend.map(t => t.total));
  const first = p.trend.find(t => t.total !== 0) ?? p.trend[0];
  const last = p.trend[p.trend.length - 1];
  const monthLabel = (k: string) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
  const body = `<p class="lead">${lead}</p>
<table><thead><tr><th>Line</th><th class="n">${esc(f.symbol)}</th><th>As of</th><th>Basis</th><th>Status</th></tr></thead><tbody>${rows.join('')}</tbody></table>
<div class="two"><div><h2>Change in ${esc(p.monthName)}</h2><table style="margin-top:4px"><tbody>${bridge}</tbody></table>
<p class="muted">Investing and loan repayments move money between lines and don't change net worth.${b.holds ? '' : ' These don\'t add up: something was booked twice or left out.'}</p></div>
<div><h2>Mix of assets</h2>${mix}${p.trend.length > 1 ? `<h2 style="margin-top:12px">12-month trend</h2>${trend}<div class="muted" style="display:flex;justify-content:space-between"><span>${first ? `${monthLabel(first.month)} · ${esc(p.compact(first.total))}` : ''}</span><span>${last ? `${monthLabel(last.month)} · ${esc(p.compact(last.total))}` : ''}</span></div>` : ''}</div></div>`;
  return frame('Net Worth Statement', m, body,
    'Status: Confirmed · Reconciled (provider evidence) · Estimated (your estimate or a schedule) · Provisional [P] · Stale (older than its refresh limit). Values use the method and day shown. Generated by Wall·ette. Not investment advice.');
}

const dayBefore = (day: string): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

/** Twelve months as a line in ink, with a base line. */
function sparkline(points: number[]): string {
  if (points.length < 2) return '';
  const W = 320, H = 64;
  const min = Math.min(...points), max = Math.max(...points);
  const span = max - min || 1;
  const xy = points.map((v, i) => `${((i / (points.length - 1)) * (W - 8) + 4).toFixed(1)},${(H - 8 - ((v - min) / span) * (H - 16)).toFixed(1)}`);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Net worth over twelve months"><line x1="0" x2="${W}" y1="${H - 2}" y2="${H - 2}" stroke="#bbb"/><polyline points="${xy.join(' ')}" fill="none" stroke="#1a1a18" stroke-width="2" stroke-linejoin="round"/></svg>`;
}
