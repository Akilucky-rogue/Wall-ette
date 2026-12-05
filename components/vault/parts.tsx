import React from 'react';
import { AppScreen } from '../../types';
import { IS_WEB } from '../../utils/platform';
import type { LineStatus } from '../../services/ledger/reports';
import type { PeriodWaits, WaitingKind } from '../../services/ledger/reviewQueue';
import Garden from '../ui/Garden';
import { VaultHeader, VaultScopeSwitch, type VaultView } from './VaultTabs';
import { dayName, monthName, thisMonth } from './vaultMonth';
import type { ScopeStatements } from './vaultScope';

/**
 * The pieces Vault's reports share (Cash flow, Budget, Net worth): the
 * frame and header Review uses, the month stepper Entries uses, the line
 * saying why a report is Provisional, and its rows. In the app's own look
 * (the owner: "no restyling"): paper cards, the key figure on denim.
 */

/** Vault's frame: the header with its pill, then the view. */
export const VaultFrame: React.FC<{
  view: VaultView;
  onNavigate: (screen: AppScreen) => void;
  /** Cash flow, Budget and Net worth: Personal | Family | Shared first, when there's a family or a share. */
  scope?: boolean;
  children: React.ReactNode;
}> = ({ view, onNavigate, scope = false, children }) => (
  <div className={`relative flex h-auto min-h-page w-full flex-col max-w-[430px] md:max-w-2xl ${IS_WEB ? 'lg:max-w-6xl' : 'lg:max-w-4xl'} mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg`}>
    <Garden />
    <VaultHeader view={view} onNavigate={onNavigate} />
    <div className={`px-6 pt-5${IS_WEB ? ' lg:px-8' : ''}`}>
      {scope && <VaultScopeSwitch />}
      {children}
    </div>
  </div>
);

/** The view's title with what it does on the right (Edit limits, Update values, Print). */
export const ViewTitle: React.FC<{ title: string; subtitle?: React.ReactNode; children?: React.ReactNode }> = ({ title, subtitle, children }) => (
  <div className="flex items-center justify-between gap-3 mb-3">
    <div className="min-w-0">
      <h2 className="text-premium-charcoal font-display font-bold text-[20px] lg:text-[24px] leading-tight">{title}</h2>
      {subtitle != null && <p className="text-[12px] text-muted-taupe mt-0.5 truncate">{subtitle}</p>}
    </div>
    {children && <div className="flex items-center gap-2 shrink-0">{children}</div>}
  </div>
);

/** A button beside a view's title, white on paper (Edit limits, Update values). */
export const ViewButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string }> = ({ icon, children, className = '', ...rest }) => (
  <button
    type="button"
    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-black/[0.06] shadow-soft text-[13px] font-semibold text-premium-charcoal active:scale-95 transition-transform ${className}`}
    {...rest}
  >
    {icon && <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{icon}</span>}
    {children}
  </button>
);

/** The month, stepped back and forth (never past this month), as Entries steps it. */
export const MonthStepper: React.FC<{ month: string; onStep: (by: number) => void; badge?: React.ReactNode; className?: string }> = ({ month, onStep, badge, className = '' }) => (
  <div className={`flex items-center justify-between gap-2 max-w-sm mx-auto ${className}`}>
    <button onClick={() => onStep(-1)} aria-label="The month before" className="w-9 h-9 rounded-full flex items-center justify-center text-muted-taupe hover:text-sage">
      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">chevron_left</span>
    </button>
    <h3 className="text-[15px] font-display font-bold text-premium-charcoal text-center" aria-live="polite">
      {monthName(month)}
      {badge && <span className="font-sans font-semibold text-[13px] text-muted-taupe"> · {badge}</span>}
    </h3>
    <button onClick={() => onStep(1)} disabled={month >= thisMonth()} aria-label="The month after" className="w-9 h-9 rounded-full flex items-center justify-center text-muted-taupe hover:text-sage disabled:opacity-30">
      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">chevron_right</span>
    </button>
  </div>
);

/** The month's state beside its name: closed, revised, or nothing while open. */
export function monthBadge(s: { closed: boolean; revised: boolean; reopened: boolean }): string | undefined {
  return s.revised ? 'Revised' : s.closed ? 'closed' : s.reopened ? 'reopened' : undefined;
}

/**
 * One line under the stepper: why the month is closed or open, with the
 * way to reopen it or close it again (each logged with its time).
 */
export const MonthStatusLine: React.FC<{
  month: string;
  status: {
    covered: boolean; closed: boolean; reopened: boolean; revised: boolean;
    mark?: { closedAt?: string; reopenedAt?: string; snapshot?: { at: string } };
    waitingFor: { label: string; reach: string }[];
    reopen: () => void; close: () => void;
    /** Someone else's month (Vault › Family or Shared): no Reopen or Close. */
    readOnly?: boolean;
  };
  asOf: string;
}> = ({ month, status: s, asOf }) => {
  const end = dayName(asOf);
  const when = (iso?: string) => (iso ? dayName(iso.slice(0, 10)) : '');
  const link = 'font-semibold text-sage underline underline-offset-2';
  let text: React.ReactNode;
  if (s.readOnly) {
    text = month === thisMonth() ? <>This month so far, up to {end}.</>
      : s.closed ? <>{s.revised ? 'Revised since it closed' : `Closed: the statements reach ${end}`}.</>
      : s.reopened ? <>Reopened.</> : <>Open: not every account's statements reach {end}.</>;
  } else if (month === thisMonth()) {
    text = <>This month so far, up to {end}.</>;
  } else if (s.closed && s.revised) {
    text = <>Revised: its numbers have changed since it closed on {when(s.mark?.snapshot?.at ?? s.mark?.closedAt)}. <button type="button" onClick={s.reopen} className={link}>Reopen</button></>;
  } else if (s.closed) {
    text = <>Closed: every account's statements reach {end}. <button type="button" onClick={s.reopen} className={link}>Reopen</button></>;
  } else if (s.reopened) {
    text = <>Reopened on {when(s.mark?.reopenedAt)}. Changes are kept in its log. <button type="button" onClick={s.close} className={link}>Close it again</button></>;
  } else if (s.waitingFor.length > 0) {
    const names = s.waitingFor.slice(0, 2).map(a => `${a.label} (to ${dayName(a.reach, false)})`).join(' and ');
    const more = s.waitingFor.length > 2 ? ` and ${s.waitingFor.length - 2} more` : '';
    text = <>Open until statements reach {end}: {names}{more}.</>;
  } else {
    text = <>Open: no statements cover it yet.</>;
  }
  return <p className="text-[12px] text-muted-taupe text-center leading-snug mt-0.5 mb-3">{text}</p>;
};

/** Why Vault › Family or Shared has nothing for a view in a month. */
export function scopeMissing(s: ScopeStatements, view: 'cashflow' | 'budget' | 'networth', month: string): string {
  if (!s.loaded) return 'Loading…';
  if (s.older) {
    return s.kind === 'family'
      ? "The household's months come from an older Wall·ette: its statements show here once members update. Home › Family has its summary."
      : `${s.who}'s Wall·ette is older: their statements show here once they update it. Home › Shared has what they share now.`;
  }
  if (s.kind === 'shared' && s.level === 'balances' && view !== 'networth') return `${s.who} shares Balances: net worth only.`;
  if (s.kind === 'family' && view === 'networth') return "No one in the household adds their net worth to the household's yet. Each member can, in Family settings.";
  return s.kind === 'family' ? `No member shares ${monthName(month)} with the family.` : `${s.who} doesn't share ${monthName(month)} with you.`;
}

/**
 * Vault › Family or Shared with nothing for this view or month: why (a
 * share of Balances has no cash flow; a month not shared; an older app),
 * with a way on where there is one.
 */
export const ScopeNote: React.FC<{ children: React.ReactNode; action?: { label: string; onClick: () => void } }> = ({ children, action }) => (
  <div className="flex flex-col items-center py-12 text-center px-4">
    <span className="material-symbols-outlined text-[36px] text-muted-taupe/70" aria-hidden="true">visibility</span>
    <p className="mt-3 text-[14px] text-premium-charcoal leading-relaxed max-w-sm">{children}</p>
    {action && (
      <button type="button" onClick={action.onClick} className="mt-4 px-5 py-2.5 rounded-full bg-sage-light text-sage text-[13px] font-semibold">
        {action.label}
      </button>
    )}
  </div>
);

/** A note on sand: what keeps a report Provisional, with the way to sort it. */
export const SandNote: React.FC<{ children: React.ReactNode; action?: { label: string; onClick: () => void }; className?: string }> = ({ children, action, className = '' }) => (
  <div className={`rounded-2xl bg-sand-light text-sand-ink px-4 py-3 text-[13px] leading-snug ${className}`} role="note">
    {children}
    {action && <> <button type="button" onClick={action.onClick} className="font-semibold underline underline-offset-2">{action.label}</button></>}
  </div>
);

const WAIT_WORDS: Readonly<Record<WaitingKind, (n: number, inCount: number) => string>> = {
  emi: n => `${n} ${n === 1 ? 'EMI awaits' : 'EMIs await'} the lender's split`,
  fd: n => `${n} FD ${n === 1 ? 'maturity awaits' : 'maturities await'} the bank's advice`,
  bond: n => `${n} bond ${n === 1 ? 'payment awaits' : 'payments await'} its advice`,
  insurance: n => `${n} ${n === 1 ? 'credit awaits' : 'credits await'} the insurer's letter`,
  card: n => `${n} card ${n === 1 ? 'bill awaits' : 'bills await'} the card statement`,
};

/** "₹4,200 in 3 payments not sorted; 1 credit awaits the insurer's letter". */
export function waitsSentence(w: PeriodWaits, money: (n: number) => string): string {
  const parts: string[] = [];
  const u = w.unsorted;
  if (u.count > 0) {
    const what = u.inCount === 0 ? (u.count === 1 ? 'payment' : 'payments') : u.outCount === 0 ? (u.count === 1 ? 'credit' : 'credits') : 'entries';
    parts.push(`${money(u.amount)} in ${u.count} ${what} not sorted`);
  }
  for (const kind of ['emi', 'card', 'fd', 'bond', 'insurance'] as const) {
    const k = w.waiting[kind];
    if (k && k.count > 0) parts.push(WAIT_WORDS[kind](k.count, k.inCount));
  }
  return parts.join('; ');
}

/** How a reported number is known, as a coloured dot: confirmed, estimated, awaiting evidence, or out of date. */
export const STATUS_DOT: Readonly<Record<LineStatus | 'stale', { cls: string; word: string }>> = {
  reconciled: { cls: 'bg-sage', word: 'Reconciled' },
  confirmed: { cls: 'bg-sage', word: 'Confirmed' },
  estimated: { cls: 'bg-ocean', word: 'Estimated' },
  provisional: { cls: 'bg-sand', word: 'Provisional' },
  stale: { cls: 'bg-muted-taupe/50', word: 'Out of date' },
};

export const StatusDot: React.FC<{ status: LineStatus | 'stale'; className?: string }> = ({ status, className = '' }) => (
  <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${STATUS_DOT[status].cls} ${className}`} aria-hidden="true" />
);

/** A line of a report: its name (and a note under it), its amount. */
export const ReportRow: React.FC<{
  label: React.ReactNode;
  note?: React.ReactNode;
  amount: React.ReactNode;
  strong?: boolean;
  className?: string;
}> = ({ label, note, amount, strong = false, className = '' }) => (
  <div className={`flex items-baseline justify-between gap-3 py-2.5 border-t border-premium-charcoal/[0.06] first:border-t-0 ${className}`}>
    <div className="min-w-0">
      <p className={`text-[14px] text-premium-charcoal ${strong ? 'font-semibold' : ''}`}>{label}</p>
      {note != null && <p className="text-[11px] text-muted-taupe mt-0.5 flex items-center gap-1.5">{note}</p>}
    </div>
    <p className={`text-[14px] tabular-nums text-premium-charcoal shrink-0 ${strong ? 'font-semibold' : ''}`}>{amount}</p>
  </div>
);

/** A card's head: its name and its total. */
export const CardHead: React.FC<{ title: string; total?: React.ReactNode; className?: string }> = ({ title, total, className = '' }) => (
  <div className={`flex items-baseline justify-between gap-3 pb-2 ${className}`}>
    <h3 className="text-[15px] font-semibold text-premium-charcoal">{title}</h3>
    {total != null && <span className="text-[15px] font-semibold text-premium-charcoal tabular-nums">{total}</span>}
  </div>
);

/**
 * An amount typed in the currency amounts are shown in, kept in rupees:
 * saved when the field is left (or Enter), cleared to nothing for none.
 */
export const MoneyInput: React.FC<{
  id?: string;
  /** Rupees; 0 for none. */
  value: number;
  onSave: (rupees: number) => void;
  label: string;
  placeholder?: string;
  rate: number;
  digits: number;
  symbol: string;
  className?: string;
}> = ({ id, value, onSave, label, placeholder = 'None', rate, digits, symbol, className = '' }) => {
  const shown = value > 0 ? String(Math.round(value * rate * 10 ** digits) / 10 ** digits) : '';
  const [typed, setTyped] = React.useState<string | null>(null);
  const done = () => {
    if (typed === null) return;
    const n = parseFloat(typed);
    const next = typed.trim() === '' || !Number.isFinite(n) || n <= 0 ? 0 : Math.round((n / rate) * 100) / 100;
    if (typed !== shown) onSave(next);
    setTyped(null);
  };
  return (
    <span className={`relative inline-flex items-center ${className}`}>
      <span className="absolute left-3 text-muted-taupe text-[13px] pointer-events-none" aria-hidden="true">{symbol}</span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={typed ?? shown}
        placeholder={placeholder}
        onChange={e => { const v = e.target.value.replace(/[^\d.]/g, ''); if (/^\d*\.?\d{0,2}$/.test(v)) setTyped(v); }}
        onBlur={done}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        className="w-full bg-zen-bg shadow-pressed border-none rounded-xl py-2 pl-7 pr-3 text-[14px] font-semibold text-premium-charcoal text-right tabular-nums outline-none focus:ring-1 focus:ring-sage"
      />
    </span>
  );
};

/**
 * Print or PDF beside a view's title (the owner's designs: a printer on
 * phones, "Print or PDF" on computers): makes the statement, then says
 * where it went.
 */
export const PrintButton: React.FC<{ make: () => Promise<string> }> = ({ make }) => {
  const [note, setNote] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 7000);
    return () => clearTimeout(t);
  }, [note]);
  const go = async () => {
    if (busy) return;
    setBusy(true);
    try { setNote(await make()); } catch { setNote("That didn't work. Try again."); }
    setBusy(false);
  };
  return (
    <span className="relative inline-flex">
      <ViewButton icon="print" onClick={() => { void go(); }} disabled={busy} aria-label="Print or save as PDF" className="!px-3 lg:!px-4">
        <span className="hidden lg:inline">Print or PDF</span>
      </ViewButton>
      {note && (
        <span role="status" className="absolute right-0 top-full mt-2 z-20 w-60 rounded-2xl bg-premium-charcoal text-white text-[12px] leading-snug px-3.5 py-2.5 shadow-float">
          {note}
        </span>
      )}
    </span>
  );
};

/** What a month's statement says of it: closed, reopened, revised, or so far. */
export function monthStateWords(s: { closed: boolean; revised: boolean; reopened: boolean }, running: boolean): string | undefined {
  return running ? 'So far' : s.revised ? 'Revised' : s.closed ? 'Month closed' : s.reopened ? 'Reopened' : 'Month open';
}
