import React, { useState } from 'react';
import { AppScreen } from '../../types';
import { useWallet } from '../../context/WalletContext';
import type { CashFlowReport, ReportLine } from '../../services/ledger/reports';
import { Card } from '../ui/Paper';
import { Denim, DenimFigure, DenimLabel, Pocket } from '../ui/Denim';
import { Mascot } from '../ui/Brand';
import { VIZ } from '../charts/kit';
import {
  CardHead, MonthStatusLine, MonthStepper, PrintButton, ReportRow, SandNote, ScopeNote, StatusDot, VaultFrame, ViewTitle, monthBadge, monthStateWords,
  scopeMissing, waitsSentence,
} from './parts';
import { useCashFlow, useMonthStatus } from './useReports';
import { scopeEntries, useScopeStatements } from './vaultScope';
import { dayName, monthName, monthShort, useVaultMonth } from './vaultMonth';
import { awaitingNotes, printStatement, useStatementSetup } from './printStatement';
import { cashFlowStatementHtml } from '../../services/ledger/statements';
import PlanLock from '../account/PlanLock';
import { usePlan } from '../../services/plan';
import { opens } from '../../services/planRules';

/**
 * Vault › Cash flow (the owner's 1.15.0 design): the month's money in and
 * spending from the ledger, the surplus and how much of money in it is,
 * and where the surplus went: invested, lent, loans and the card, money
 * awaiting evidence, to the net change in cash, which ties to the bank
 * statements. Provisional while anything in it is unsorted or awaits a
 * document.
 */
const CashFlow: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const { transactions, bookingOf, formatWhole, formatAmountCompact } = useWallet();
  // Vault › Family or Shared: their statements, read only (vaultScope.ts).
  const other = useScopeStatements();
  const statementsOpen = opens(usePlan().access, 'statements');
  const [month, step] = useVaultMonth(other ? scopeEntries(other) : transactions);
  const r = useCashFlow(month);
  const cf = r.cf;
  const status = useMonthStatus(month);
  const setup = useStatementSetup();
  // The Cash Flow Statement (the owner's print design), with note A for what awaits evidence.
  const print = () => printStatement(cashFlowStatementHtml({
    cf, tiesToStatements: r.ties.length ? r.ties.every(t => t.ties) : null,
    awaiting: other ? [] : awaitingNotes(transactions, bookingOf, r.from, r.to, setup.f.money),
    fromDay: dayName(r.from), toDay: dayName(r.to),
  }, {
    who: setup.who, view: setup.view, period: `${Number(r.from.slice(8))}–${Number(r.to.slice(8))} ${monthName(month)}`,
    through: `Data through ${dayName(r.asOf)}`, generated: setup.generated(), monthState: monthStateWords(status, r.running),
  }, setup.f), `wall-ette-cash-flow-${month}`);
  const money = formatWhole;
  const signed = (n: number) => (n > 0 ? `+${money(n)}` : money(n));
  const pct = (x: number | null) => (x === null ? '—' : `${(Math.round(x * 1000) / 10).toLocaleString('en-IN')}%`);
  const when = r.running ? 'this month' : `in ${monthShort(month)}`;

  // Your own Cash flow statement is Plus's; what a family or a share shows you stays open.
  if (!other && !statementsOpen) {
    return (
      <VaultFrame view="cashflow" onNavigate={onNavigate} scope>
        <ViewTitle title="Cash flow" />
        <PlanLock reason="statements" />
      </VaultFrame>
    );
  }
  if (!other && transactions.length === 0) {
    return (
      <VaultFrame view="cashflow" onNavigate={onNavigate} scope>
        <Empty onNavigate={onNavigate} />
      </VaultFrame>
    );
  }
  if (other && !r.shown) {
    return (
      <VaultFrame view="cashflow" onNavigate={onNavigate} scope>
        <ViewTitle title="Cash flow" subtitle={other.who} />
        <MonthStepper month={month} onStep={step} />
        <ScopeNote>{scopeMissing(other, 'cashflow', month)}</ScopeNote>
      </VaultFrame>
    );
  }

  const waits = waitsSentence(r.waits, money);
  return (
    <VaultFrame view="cashflow" onNavigate={onNavigate} scope>
      <ViewTitle title="Cash flow" subtitle={other?.who}><PrintButton make={print} /></ViewTitle>
      <MonthStepper month={month} onStep={step} badge={monthBadge(status)} />
      <MonthStatusLine month={month} status={status} asOf={r.asOf} />
      {waits && (
        <SandNote className="mb-4" action={other ? undefined : { label: 'Sort now', onClick: () => onNavigate(AppScreen.MONEY_MOVED) }}>
          <span className="font-semibold">Provisional.</span> {waits}.
        </SandNote>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:gap-5 lg:items-start space-y-4 lg:space-y-0">
        <div className="space-y-4 min-w-0">
          <Denim aria-label={`Surplus ${when}`}>
            <DenimLabel className="tracking-wide">{cf.surplus < 0 ? `Spent more than came in ${when}` : `Surplus ${when}`}</DenimLabel>
            <DenimFigure className="mt-3">{money(cf.surplus)}</DenimFigure>
            <p className="mt-3 text-[12px] font-medium text-denim-mut">
              {cf.savingsRate === null ? 'Nothing came in' : `${pct(cf.savingsRate)} of money in saved`}
              {r.prev.savingsRate !== null && <> · {monthShort(r.prev.from.slice(0, 7)).slice(0, 3)} {pct(r.prev.savingsRate)}</>}
            </p>
            <div className="grid grid-cols-2 gap-2.5 mt-3">
              <Pocket label="Money in" icon="south_west" value={formatAmountCompact(cf.moneyIn.total)} />
              <Pocket label="Spending" icon="north_east" value={formatAmountCompact(cf.spending.total)} />
            </div>
          </Denim>

          <Card>
            <CardHead title="Money in" total={money(cf.moneyIn.total)} />
            {cf.moneyIn.lines.length === 0
              ? <p className="text-[13px] text-muted-taupe py-2">Nothing came in {when}.</p>
              : cf.moneyIn.lines.map(l => <LineRow key={l.key} line={l} money={money} />)}
          </Card>

          <SpendingCard cf={cf} money={money} when={when} />
        </div>

        <div className="space-y-4 min-w-0">
          <WhereItWent cf={cf} money={money} signed={signed} ties={r.ties} />
          <p className="text-[11px] text-muted-taupe leading-relaxed px-1">
            Card purchases count on the day you swipe; paying the card's bill is money moved, not spending. Refunds reduce
            the group they came back to. Money between your own accounts isn't counted. Unsorted money is in neither money
            in nor spending until you say what it was.
          </p>
        </div>
      </div>
    </VaultFrame>
  );
};

/** A report line: its name, a dot when it's an estimate or awaits evidence, its amount. */
const LineRow: React.FC<{ line: ReportLine; money: (n: number) => string; swatch?: string }> = ({ line, money, swatch }) => (
  <ReportRow
    label={
      <span className="inline-flex items-center gap-2">
        {swatch && <svg width="10" height="10" aria-hidden="true" className="shrink-0"><rect width="10" height="10" rx="2" fill={swatch} /></svg>}
        {line.label}
        {(line.status === 'estimated' || line.status === 'provisional') && (
          <>
            <StatusDot status={line.status} />
            <span className="sr-only">, {line.status === 'estimated' ? 'estimated' : 'awaiting evidence'}</span>
          </>
        )}
      </span>
    }
    amount={money(line.amount)}
  />
);

const SHOW = 6;

/**
 * Spending by group (Family Support on its own line, taxes last): the
 * biggest three as a bar in the app's money-out steps, the rest together,
 * then the lines, six at first.
 */
const SpendingCard: React.FC<{ cf: CashFlowReport; money: (n: number) => string; when: string }> = ({ cf, money, when }) => {
  const [all, setAll] = useState(false);
  const lines = cf.spending.lines;
  const positive = lines.filter(l => l.amount > 0).sort((a, b) => b.amount - a.amount);
  const sum = positive.reduce((s, l) => s + l.amount, 0);
  const fills = [VIZ.out1, VIZ.out, VIZ.out3];
  const top = positive.slice(0, 3).map((l, i) => ({ key: l.key, label: l.label, amount: l.amount, fill: fills[i] }));
  const rest = sum - top.reduce((s, t) => s + t.amount, 0);
  const blocks = rest > 0 ? [...top, { key: 'rest', label: 'The rest', amount: rest, fill: VIZ.ctx }] : top;
  const swatch = new Map(top.map(t => [t.key, t.fill]));
  const shown = all ? lines : lines.slice(0, SHOW);
  const hidden = lines.slice(SHOW);

  return (
    <Card>
      <CardHead title="Spending" total={money(cf.spending.total)} />
      {sum > 0 && (
        <div
          className="flex h-3 w-full gap-[2px] rounded-full overflow-hidden mb-2"
          role="img"
          aria-label={blocks.map(b => `${b.label} ${Math.round((b.amount / sum) * 100)}%`).join(', ')}
        >
          {blocks.map(b => <span key={b.key} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(b.amount / sum) * 100}%`, background: b.fill }} />)}
        </div>
      )}
      {lines.length === 0
        ? <p className="text-[13px] text-muted-taupe py-2">Nothing spent {when}.</p>
        : shown.map(l => <LineRow key={l.key} line={l} money={money} swatch={swatch.get(l.key) ?? (rest > 0 && l.amount > 0 ? VIZ.ctx : undefined)} />)}
      {hidden.length > 0 && (
        <button
          type="button"
          onClick={() => setAll(v => !v)}
          aria-expanded={all}
          className="w-full flex items-baseline justify-between gap-3 py-2.5 border-t border-premium-charcoal/[0.06] text-left"
        >
          <span className="text-[14px] text-sage font-semibold">{all ? 'Fewer groups' : `${hidden.length} more ${hidden.length === 1 ? 'group' : 'groups'}`}</span>
          {!all && <span className="text-[14px] tabular-nums text-premium-charcoal">{money(hidden.reduce((s, l) => s + l.amount, 0))}</span>}
        </button>
      )}
    </Card>
  );
};

/** How a section's lines read in the note under it: "Home loan −12,000 · Card +3,000". */
const linesNote = (lines: ReportLine[], money: (n: number) => string, signed: (n: number) => string) =>
  lines.slice(0, 3).map(l => `${l.label} ${signed(l.amount)}`).join(' · ') + (lines.length > 3 ? ` · ${lines.length - 3} more` : '');

/**
 * Where the surplus went: sections 4 to 8 of the Cash Flow statement, to the
 * net change in cash and bank, with how it ties to the bank statements.
 */
const WhereItWent: React.FC<{
  cf: CashFlowReport;
  money: (n: number) => string;
  signed: (n: number) => string;
  ties: { account: string; day: string; bank: number; books: number; ties: boolean }[];
}> = ({ cf, money, signed, ties }) => {
  const loans = cf.financing.lines.filter(l => l.key.startsWith('loan:'));
  const card = cf.financing.lines.filter(l => l.key === 'card');
  const owner = cf.financing.lines.filter(l => l.key.startsWith('owner:'));
  const financingLabel = loans.length && card.length ? 'Loans and the card' : loans.length ? (cf.financing.total < 0 ? 'Loan principal repaid' : 'Borrowed') : card.length ? 'Credit card' : "Owner's money";
  const off = ties.filter(t => !t.ties);
  return (
    <Card>
      <CardHead title={cf.surplus < 0 ? 'How the shortfall was met' : 'Where the surplus went'} />
      <ReportRow label="Surplus" amount={money(cf.surplus)} strong />
      {cf.investing.total !== 0 && (
        <ReportRow
          label={cf.investing.total < 0 ? 'Invested' : 'Investments sold'}
          note={linesNote(cf.investing.lines, money, signed)}
          amount={signed(cf.investing.total)}
        />
      )}
      {cf.lending.total !== 0 && (
        <ReportRow label={cf.lending.total < 0 ? 'Lent' : 'Lending recovered'} note={linesNote(cf.lending.lines, money, signed)} amount={signed(cf.lending.total)} />
      )}
      {(loans.length > 0 || card.length > 0) && (
        <ReportRow label={financingLabel} note={linesNote([...loans, ...card], money, signed)} amount={signed([...loans, ...card].reduce((s, l) => s + l.amount, 0))} />
      )}
      {owner.length > 0 && (
        <ReportRow label="Owner's money" note={linesNote(owner, money, signed)} amount={signed(owner.reduce((s, l) => s + l.amount, 0))} />
      )}
      {cf.awaiting.total !== 0 && (
        <ReportRow
          label={<span className="inline-flex items-center gap-2">Awaiting evidence <StatusDot status="provisional" /></span>}
          note="Unsorted money, and payments waiting for a document"
          amount={signed(cf.awaiting.total)}
        />
      )}
      {cf.added !== 0 && (
        <ReportRow label="Balances added" note="An account's opening balance, or cash counted" amount={signed(cf.added)} />
      )}
      <ReportRow label="Net change in cash" amount={signed(cf.netCash)} strong />

      {!cf.ties ? (
        <TieNote tone="rose" icon="error">
          These don't add up to the change in your balances ({signed(cf.closing - cf.opening)}). Something was booked twice or left out; an entry in Review may explain it.
        </TieNote>
      ) : off.length > 0 ? (
        <TieNote tone="sand" icon="info">
          Closing {money(cf.closing)}. {off.length === 1 ? 'One account differs' : `${off.length} accounts differ`} from {off.length === 1 ? 'its statement' : 'their statements'}: the books say {money(off[0].books)} on {dayName(off[0].day, false)}, the statement {money(off[0].bank)}.
        </TieNote>
      ) : ties.length > 0 ? (
        <TieNote tone="sage" icon="check">
          Closing {money(cf.closing)} matches your bank {ties.length === 1 ? 'statement' : 'statements'}.
        </TieNote>
      ) : (
        <TieNote tone="plain" icon="account_balance">
          Closing {money(cf.closing)} in cash and bank. No statement ends in this month to check it against.
        </TieNote>
      )}
    </Card>
  );
};

const TONES = {
  sage: 'bg-sage-light text-premium-charcoal',
  sand: 'bg-sand-light text-sand-ink',
  rose: 'bg-rose-light text-rose',
  plain: 'bg-zen-bg text-muted-taupe',
} as const;

const TieNote: React.FC<{ tone: keyof typeof TONES; icon: string; children: React.ReactNode }> = ({ tone, icon, children }) => (
  <p className={`mt-3 flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-[12px] leading-snug ${TONES[tone]}`}>
    <span className={`material-symbols-outlined text-[16px] mt-px ${tone === 'sage' ? 'text-sage' : ''}`} aria-hidden="true">{icon}</span>
    <span>{children}</span>
  </p>
);

/** Before there's an entry: what Cash flow will show, and the way to start. */
export const Empty: React.FC<{ onNavigate: (screen: AppScreen) => void; what?: string }> = ({ onNavigate, what = 'Cash flow shows what came in, what was spent, and where the rest went, a month at a time.' }) => (
  <div className="flex flex-col items-center py-14 text-center">
    <Mascot pose="think" height={112} />
    <p className="text-premium-charcoal font-display text-lg font-bold mt-4">Nothing to report yet</p>
    <p className="text-muted-taupe text-[13px] mt-2 max-w-xs leading-relaxed">{what} Import a bank statement to begin.</p>
    <button
      onClick={() => onNavigate(AppScreen.IMPORT)}
      className="mt-6 px-5 py-2.5 bg-sage text-white rounded-full text-sm font-semibold shadow-soft active:scale-95 transition-transform"
    >
      Import a statement
    </button>
  </div>
);

export default CashFlow;
