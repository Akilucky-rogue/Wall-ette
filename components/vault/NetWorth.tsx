import React, { useState } from 'react';
import { AppScreen } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { worthChangeWords, type MixSlice, type NetWorthReport, type WorthBridge, type WorthLine } from '../../services/ledger/reports';
import type { LedgerAccount } from '../../services/ledger/accounts';
import { Card } from '../ui/Paper';
import { Denim, DenimFigure, DenimLabel } from '../ui/Denim';
import { ChartCard, Tooltip, usePointer, useWidth, VIZ } from '../charts/kit';
import { Empty } from './CashFlow';
import UpdateValues from './UpdateValues';
import {
  CardHead, MonthStatusLine, MonthStepper, PrintButton, ReportRow, SandNote, STATUS_DOT, StatusDot, VaultFrame, ViewButton, ViewTitle, monthBadge, monthStateWords, ScopeNote, scopeMissing,
} from './parts';
import { scopeEntries, useScopeStatements } from './vaultScope';
import { useMonthStatus, useNetWorth } from './useReports';
import { dayName, monthShort, thisMonth, useVaultMonth } from './vaultMonth';
import { printStatement, useStatementSetup } from './printStatement';
import { netWorthStatementHtml } from '../../services/ledger/statements';
import PlanLock from '../account/PlanLock';
import { usePlan } from '../../services/plan';
import { opens } from '../../services/planRules';

/**
 * Vault › Net worth (the owner's 1.15.0 design): what you own and owe at the
 * month's end (today, for this month), one line per kind, each with how its
 * value is known and on what day; money awaiting evidence (Provisional);
 * how it changed in the month (opening + surplus + gains + values = closing);
 * the twelve months before; and what the assets are made of. Values of
 * property, investments and loans are set in Update values.
 */
const NetWorth: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const { transactions, book, formatWhole, formatAmountCompact } = useWallet();
  // Vault › Family or Shared: their net worth, read only (vaultScope.ts).
  const other = useScopeStatements();
  const worthOpen = opens(usePlan().access, 'net-worth');
  const [month, step] = useVaultMonth(other ? scopeEntries(other) : transactions);
  const r = useNetWorth(month);
  const status = useMonthStatus(month);
  const [updating, setUpdating] = useState<string | null | false>(false);
  const money = formatWhole;
  const nw = r.nw;
  const when = r.running ? 'this month' : `in ${monthShort(month)}`;
  const big = Math.abs(nw.total) >= 1e7;
  const setup = useStatementSetup();
  // The Net Worth Statement (the owner's print design).
  const print = () => printStatement(netWorthStatementHtml({
    nw, bridge: r.bridge, mix: r.mix, trend: r.trend, awaitingCount: r.waits.count, monthName: monthShort(month),
    day: d => dayName(d), compact: formatAmountCompact,
  }, {
    who: setup.who, view: setup.view, period: `As of ${dayName(r.asOf)}`, generated: setup.generated(), monthState: monthStateWords(status, r.running),
  }, setup.f), `wall-ette-net-worth-${r.asOf}`);

  // Your own net worth (investments, loans, things you own, and its
  // statement) is Plus's; what a family or a share shows you stays open.
  if (!other && !worthOpen) {
    return (
      <VaultFrame view="networth" onNavigate={onNavigate} scope>
        <ViewTitle title="Net worth" />
        <PlanLock reason="net-worth" />
      </VaultFrame>
    );
  }
  if (other && !r.shown) {
    return (
      <VaultFrame view="networth" onNavigate={onNavigate} scope>
        <ViewTitle title="Net worth" subtitle={other.who} />
        <MonthStepper month={month} onStep={step} />
        <ScopeNote>{scopeMissing(other, 'networth', month)}</ScopeNote>
      </VaultFrame>
    );
  }
  if (!other && transactions.length === 0 && nw.assets.lines.length === 0 && nw.liabilities.lines.length === 0) {
    return (
      <VaultFrame view="networth" onNavigate={onNavigate} scope>
        <ViewTitle title="Net worth"><ViewButton icon="edit_note" onClick={() => setUpdating(null)}>Update values</ViewButton></ViewTitle>
        <Empty onNavigate={onNavigate} what="Net worth adds up what you own and owe: your accounts, investments, property and loans." />
        {updating !== false && <UpdateValues focus={updating} onClose={() => setUpdating(false)} />}
      </VaultFrame>
    );
  }

  const ownNoStatement = nw.assets.lines.some(l => l.accounts.some(k => k.startsWith('liquid:own:')));
  const stale = [...nw.assets.lines, ...nw.liabilities.lines].some(l => l.status === 'stale');
  return (
    <VaultFrame view="networth" onNavigate={onNavigate} scope>
      <ViewTitle title="Net worth" subtitle={other?.who}>
        {!other && <ViewButton icon="edit_note" onClick={() => setUpdating(null)}>Update values</ViewButton>}
        <PrintButton make={print} />
      </ViewTitle>
      <MonthStepper month={month} onStep={step} badge={monthBadge(status)} />
      <MonthStatusLine month={month} status={status} asOf={r.asOf} />
      {r.waits.count > 0 && (
        <SandNote className="mb-4" action={other ? undefined : { label: 'Review', onClick: () => onNavigate(AppScreen.MONEY_MOVED) }}>
          {r.waits.count} {r.waits.count === 1 ? 'item' : 'items'} ({nw.awaiting > 0 ? '+' : ''}{money(nw.awaiting)}) {r.waits.count === 1 ? 'awaits' : 'await'} a sort or evidence, so net worth is Provisional.
        </SandNote>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:gap-5 lg:items-start space-y-4 lg:space-y-0">
        <div className="space-y-4 min-w-0">
          <Denim aria-label={`Net worth as of ${dayName(r.asOf)}`}>
            <div className="flex items-center justify-between gap-3">
              <DenimLabel className="tracking-wide">As of {dayName(r.asOf)}</DenimLabel>
              {nw.provisional && <span className="shrink-0 rounded-full bg-sand-light text-sand-ink px-2.5 py-0.5 text-[11px] font-semibold">Provisional</span>}
            </div>
            <DenimFigure className="mt-3">{big ? formatAmountCompact(nw.total) : money(nw.total)}</DenimFigure>
            {big && <p className="mt-1.5 text-[13px] font-medium text-denim-mut tabular-nums">{money(nw.total)}</p>}
            <p className="mt-2 text-[12px] font-medium text-denim-mut">
              {worthChangeWords(r.bridge, when, formatAmountCompact)}
            </p>
            <Sparkline points={r.trend.map(t => t.total)} />
          </Denim>

          <Lines title="Assets" total={money(nw.assets.total)} lines={nw.assets.lines} held={r.held} accounts={book.accounts} money={money} onUpdate={other ? undefined : k => setUpdating(k)} />
          {nw.liabilities.lines.length > 0 && (
            <Lines title="Liabilities" total={money(-nw.liabilities.total)} lines={nw.liabilities.lines} held={r.held} accounts={book.accounts} money={money} onUpdate={other ? undefined : k => setUpdating(k)} />
          )}
          {nw.awaiting !== 0 && (
            <Card>
              <ReportRow
                label={<span className="inline-flex items-center gap-2">Awaiting evidence <StatusDot status="provisional" /></span>}
                note="Unsorted money, and payments waiting for a document"
                amount={`${nw.awaiting > 0 ? '+' : ''}${money(nw.awaiting)}`}
              />
            </Card>
          )}
          <p className="text-[11px] text-muted-taupe leading-relaxed px-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            {(['confirmed', 'estimated', 'provisional', ...(stale ? ['stale' as const] : [])] as const).map(s => (
              <span key={s} className="inline-flex items-center gap-1.5"><StatusDot status={s} />{STATUS_DOT[s].word}</span>
            ))}
            <span>Each value uses its own method and day.{other ? '' : " Tap a line for what's in it."}{!other && ownNoStatement ? ' An account of yours with no statement yet shows what your transfers put there.' : ''}</span>
          </p>
        </div>

        <div className="space-y-4 min-w-0">
          <WhatChanged bridge={r.bridge} invested={r.cf.investing.bought} repaid={r.cf.financing.repaid} month={month} money={money} />
          <Trend trend={r.trend} money={money} compact={formatAmountCompact} />
          {r.mix.length > 0 && <Mix mix={r.mix} nw={nw} spending={r.cf.spending.total} month={month} />}
        </div>
      </div>
      {updating !== false && <UpdateValues focus={updating} onClose={() => setUpdating(false)} />}
    </VaultFrame>
  );
};

// 'Prices' only in what someone still on 1.15.0 or 1.15.1 shares.
const BASIS: Readonly<Record<string, string>> = { 'Statement': 'Statement', 'Your value': 'Your value', 'Cost': 'At cost', 'Ledger': 'From entries', 'Prices': 'At prices' };
const basisText = (l: WorthLine) =>
  l.key === 'Cash and bank' ? 'Your accounts' : l.basis.split(', ').map(b => BASIS[b] ?? b).join(', ');

/** Assets or liabilities: a line per kind, how it's known and when; tap one for its accounts. */
const Lines: React.FC<{
  title: string;
  total: string;
  lines: WorthLine[];
  held: ReadonlyMap<string, number>;
  accounts: ReadonlyMap<string, LedgerAccount>;
  money: (n: number) => string;
  /** Your own only: someone else's lines have no accounts to open. */
  onUpdate?: (account: string) => void;
}> = ({ title, total, lines, held, accounts, money, onUpdate }) => {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card>
      <CardHead title={title} total={total} />
      {lines.map(l => {
        const on = open === l.key;
        return (
          <div key={l.key} className="border-t border-premium-charcoal/[0.06] first:border-t-0">
            <button type="button" onClick={() => setOpen(on ? null : l.key)} aria-expanded={on} disabled={!onUpdate} className="w-full flex items-center justify-between gap-3 py-2.5 text-left disabled:cursor-default">
              <span className="min-w-0">
                <span className="block text-[14px] text-premium-charcoal">{l.label}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-taupe">
                  <StatusDot status={l.status} />
                  <span className="sr-only">{STATUS_DOT[l.status].word}: </span>
                  {basisText(l)}{l.asOf ? ` · ${dayName(l.asOf, false)}` : ''}{l.status === 'stale' ? (l.basis.includes('Cost') ? ' · no value yet' : ' · out of date') : ''}
                </span>
              </span>
              <span className="text-[14px] tabular-nums text-premium-charcoal shrink-0">{money(l.amount)}</span>
            </button>
            {on && (
              <ul className="pb-2.5 -mt-1 space-y-1.5">
                {l.accounts.map(k => {
                  const a = accounts.get(k);
                  const valued = k.startsWith('asset:holding:') || k.startsWith('asset:owned:') || k.startsWith('liability:');
                  return (
                    <li key={k} className="flex items-baseline justify-between gap-3 pl-3.5 text-[12px]">
                      <span className="text-muted-taupe min-w-0 truncate">
                        {a?.label ?? a?.name.replace(/^(Holding|Asset|Receivable|Liability): /, '') ?? k}
                        {valued && onUpdate && <> · <button type="button" onClick={() => onUpdate(k)} className="font-semibold text-sage">Update</button></>}
                      </span>
                      <span className="tabular-nums text-premium-charcoal shrink-0">{money((held.get(k) ?? 0) / 100)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </Card>
  );
};

/** The twelve months to this one, as a line on the denim. */
const Sparkline: React.FC<{ points: number[] }> = ({ points }) => {
  const [ref, width] = useWidth<HTMLDivElement>(280);
  const H = 44;
  if (points.length < 2) return null;
  const min = Math.min(...points), max = Math.max(...points);
  const span = max - min || 1;
  const xy = points.map((v, i) => [(i / (points.length - 1)) * (width - 4) + 2, H - 4 - ((v - min) / span) * (H - 8)] as const);
  return (
    <div ref={ref} className="mt-3" aria-hidden="true">
      <svg width={width} height={H} className="block">
        <polyline points={xy.map(p => p.join(',')).join(' ')} fill="none" stroke="var(--wallet-ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />
        <circle cx={xy[xy.length - 1][0]} cy={xy[xy.length - 1][1]} r="3" fill="var(--wallet-ink)" />
      </svg>
    </div>
  );
};

/** How net worth went from the month before's end to this one's (I-5). */
const WhatChanged: React.FC<{ bridge: WorthBridge; invested: number; repaid: number; month: string; money: (n: number) => string }> = ({ bridge: b, invested, repaid, month, money }) => {
  const signed = (n: number) => (n > 0 ? `+${money(n)}` : money(n));
  const moved = [invested > 0 ? `investing ${money(invested)}` : '', repaid > 0 ? `repaying ${money(repaid)} of loans` : ''].filter(Boolean);
  return (
    <Card>
      <CardHead title={`What changed in ${monthShort(month)}`} />
      <ReportRow label={`Net worth, ${dayName(previousDay(b.from), false)}`} amount={money(b.opening)} />
      <ReportRow label="Surplus (Cash flow)" amount={signed(b.surplus)} />
      {b.realised !== 0 && <ReportRow label="Gains on what was sold" amount={signed(b.realised)} />}
      {b.unrealised !== 0 && <ReportRow label="Market gains and your values" amount={signed(b.unrealised)} />}
      {b.added !== 0 && <ReportRow label="Balances added" note="Openings, and an owner's money in or out" amount={signed(b.added)} />}
      <ReportRow label={`Net worth, ${dayName(b.to, false)}`} amount={money(b.closing)} strong />
      {moved.length > 0 && (
        <p className="mt-2 text-[12px] text-muted-taupe leading-snug">
          {moved.join(' and ').replace(/^./, c => c.toUpperCase())} moved money between lines; it doesn't change net worth.
        </p>
      )}
      {!b.holds && <p className="mt-2 text-[12px] text-rose leading-snug">These don't add up; something was booked twice or left out.</p>}
    </Card>
  );
};

const previousDay = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

/** Net worth at each of the last twelve months' ends, with a tap for each. */
const Trend: React.FC<{ trend: { month: string; total: number }[]; money: (n: number) => string; compact: (n: number) => string }> = ({ trend, money, compact }) => {
  const [ref, width] = useWidth<HTMLDivElement>(320);
  const { active, handlers } = usePointer<number>();
  const H = 120, PAD = 8;
  const vals = trend.map(t => t.total);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || Math.max(1, Math.abs(max));
  const x = (i: number) => PAD + (i / Math.max(1, trend.length - 1)) * (width - PAD * 2);
  const y = (v: number) => H - 20 - ((v - min) / span) * (H - 36);
  const first = trend.find(t => t.total !== 0);
  const last = trend[trend.length - 1];
  const tip = active !== null ? trend[active] : null;
  const name = (m: string) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString('en-GB', { month: 'short' });
  return (
    <ChartCard
      title="12 months"
      // The two ends, not "up" or "down": a balance added on the way would count as one (24 Dec 2026).
      subtitle={first && first !== last ? `${compact(first.total)} in ${name(first.month)} ${first.month.slice(0, 4)}, ${compact(last.total)} ${last.month === thisMonth() ? 'now' : `in ${name(last.month)}`}.` : undefined}
      table={{ head: ['Month', 'Net worth'], rows: trend.map(t => [`${name(t.month)} ${t.month.slice(0, 4)}`, money(t.total)]) }}
    >
      <div ref={ref} className="relative select-none">
        <svg width={width} height={H} className="block" role="img" aria-label={`Net worth at each month's end, from ${compact(trend[0]?.total ?? 0)} to ${compact(last?.total ?? 0)}`}>
          <line x1={PAD} x2={width - PAD} y1={H - 20} y2={H - 20} stroke={VIZ.grid} />
          <polyline points={trend.map((t, i) => `${x(i)},${y(t.total)}`).join(' ')} fill="none" stroke={VIZ.in} strokeWidth="2" strokeLinejoin="round" />
          {trend.map((t, i) => (
            <g key={t.month} {...handlers(i)} tabIndex={0} className="outline-none">
              <rect x={x(i) - (width / trend.length) / 2} y={0} width={width / trend.length} height={H} fill="transparent" />
              <circle cx={x(i)} cy={y(t.total)} r={active === i || i === trend.length - 1 ? 4 : 0} fill={VIZ.in} stroke={VIZ.surface} strokeWidth="2" />
              {(i === 0 || i === trend.length - 1 || i % 3 === 0) && (
                <text x={x(i)} y={H - 4} textAnchor="middle" className="text-[10px]" fill={VIZ.mut}>{name(t.month)}</text>
              )}
            </g>
          ))}
        </svg>
        {tip && <Tooltip x={x(active!)} y={y(tip.total)} width={width} title={`${name(tip.month)} ${tip.month.slice(0, 4)}`} rows={[{ value: money(tip.total), label: 'net worth' }]} />}
      </div>
    </ChartCard>
  );
};

/** What the assets are made of, and how many months of spending cash and bank would cover. */
const Mix: React.FC<{ mix: MixSlice[]; nw: NetWorthReport; spending: number; month: string }> = ({ mix, nw, spending, month }) => {
  const fills = [VIZ.in, 'var(--sage)', 'var(--sand)', VIZ.ctx, 'var(--lavender)'];
  const cash = nw.assets.lines.find(l => l.key === 'Cash and bank')?.amount ?? 0;
  const months = spending > 0 ? cash / spending : null;
  return (
    <Card>
      <CardHead title="Mix of assets" />
      <div className="flex h-3 w-full gap-[2px] rounded-full overflow-hidden" role="img" aria-label={mix.map(m => `${m.label} ${Math.round(m.share * 1000) / 10}%`).join(', ')}>
        {mix.map((m, i) => <span key={m.label} className="h-full" style={{ width: `${m.share * 100}%`, background: fills[i % fills.length] }} />)}
      </div>
      <ul className="mt-3 grid grid-cols-1 min-[440px]:grid-cols-2 gap-x-4 gap-y-1.5">
        {mix.map((m, i) => (
          <li key={m.label} className="flex items-center gap-2 text-[12px] min-w-0">
            <svg width="10" height="10" aria-hidden="true" className="shrink-0"><rect width="10" height="10" rx="2" fill={fills[i % fills.length]} /></svg>
            <span className="text-premium-charcoal truncate">{m.label}</span>
            <span className="ml-auto text-muted-taupe tabular-nums">{(Math.round(m.share * 1000) / 10).toLocaleString('en-IN')}%</span>
          </li>
        ))}
      </ul>
      {months !== null && cash > 0 && (
        <p className="mt-3 text-[12px] text-muted-taupe leading-snug">
          Cash and bank would cover {(Math.round(months * 10) / 10).toLocaleString('en-IN')} months of {monthShort(month)}'s spending.
        </p>
      )}
    </Card>
  );
};

export default NetWorth;
