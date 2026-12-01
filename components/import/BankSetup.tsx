import React, { useMemo, useState } from 'react';
import {
  type AmountMode, type BankLayout, type BankProfile, type Cell, type ColumnKey, type Grid, type LayoutDraft, type StatementRead,
  BANK_PROFILE_LIMITS, cellText, cleanProfileName, columnCells, columnLetter, completeLayout, guessDateOrder, guessHeader,
  guessLayout, headingFits, readStatement, sharedColumns, statementFacts,
} from '../../services/bankProfile';
import { BANKS } from '../../services/accounts';
import { parseDay } from '../../utils/dates';
import { Label, fieldClass, pageFieldClass, primaryButton } from '../hub/common';

/**
 * Your own bank (docs/PLAN_YOUR_BANK.md): setting up a statement Wall-ette
 * can't read yet. The person taps the heading row, then says which column
 * is which; every row is read as they choose and proved against the
 * statement's own balances before Use this set-up opens.
 */

export interface SetupStart {
  grid: Grid;
  /**
   * A PDF's sheet with another heading row (from 1.11.0, services/pdfGrid.ts):
   * its columns come from the heading row, so choosing one cuts the lines
   * below again. Excel and CSV sheets don't change.
   */
  regrid?: (header: number) => Grid;
  /** The heading row, the layout and the bank to start from: a saved set-up's, or the one being changed. */
  header?: number;
  layout?: BankLayout;
  bank?: string;
  /** The saved set-up this changes: saving updates it. */
  profile?: BankProfile;
  /** Why it opened: the saved set-up didn't add up. */
  note?: string;
}

export interface SetupDone {
  /** The sheet the set-up was made on (a PDF's, cut for its heading row). */
  grid: Grid;
  header: number;
  layout: BankLayout;
  bank: string;
  read: StatementRead;
  last4: string | null;
  /** Save it for the bank's next statements. */
  remember: boolean;
}

interface Props {
  start: SetupStart;
  /** Signed in, so the set-up can be saved. */
  canSave: boolean;
  money: (n: number) => string;
  onCancel: () => void;
  onDone: (r: SetupDone) => void;
}

/** Rows of the sheet shown at once. */
const PREVIEW_ROWS = 12;

const showDay = (day: string) => parseDay(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** A cell as the preview shows it. */
function showCell(c: Cell): string {
  if (c instanceof Date) return isNaN(c.getTime()) ? '' : c.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  if (typeof c === 'number') return c.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return cellText(c);
}

const ROLE_SHORT: Record<ColumnKey, string> = {
  date: 'Date', narration: 'Description', narration2: 'Description', out: 'Out', in: 'In',
  amount: 'Amount', drcr: 'Dr/Cr', balance: 'Balance', ref: 'Reference',
};

const ROLE_LONG: Record<ColumnKey, string> = {
  date: 'Date', narration: 'Description', narration2: 'More description', out: 'Money out', in: 'Money in',
  amount: 'Amount', drcr: 'Dr or Cr', balance: 'Balance', ref: 'Reference',
};

const MODES: { mode: AmountMode; label: string; sub: string }[] = [
  { mode: 'split', label: 'Out and in', sub: 'A column for money out, one for money in' },
  { mode: 'drcr', label: 'Amount and Dr/Cr', sub: 'One amount, with Dr or Cr' },
  { mode: 'signed', label: 'Amount with a minus', sub: 'Money out has a minus' },
];

/** What a row that can't be read is missing. */
const WHY: Record<StatementRead['unreadable'][number]['why'], string> = {
  date: 'has no date Wall·ette can read. Check the Date column and how dates are written.',
  direction: "has no Dr or Cr. Check the Dr or Cr column.",
  both: 'has money in both Money out and Money in.',
  amount: "has an amount that isn't a number. Check the money columns.",
};

const BankSetup: React.FC<Props> = ({ start, canSave, money, onCancel, onDone }) => {
  const firstHeader = start.header ?? guessHeader(start.grid);
  const [grid, setGrid] = useState<Grid>(start.grid);
  const [header, setHeader] = useState(firstHeader);
  // The rows shown: all of a sheet's; a PDF's without the lines left blank
  // (descriptions joined to their rows, page furniture).
  const visibleRows = (g: Grid, head: number): number[] =>
    g.map((_, i) => i).filter(i => !start.regrid || i === head || (g[i] ?? []).some(c => cellText(c) !== ''));
  const [top, setTop] = useState(() => Math.max(0, visibleRows(start.grid, firstHeader).indexOf(firstHeader) - 3));
  const [draft, setDraft] = useState<LayoutDraft & { datesSure?: boolean }>(() =>
    start.layout ? { columns: { ...start.layout.columns }, dates: start.layout.dates, amounts: start.layout.amounts, datesSure: true } : guessLayout(grid, firstHeader));
  const [bank, setBank] = useState(() => start.bank ?? statementFacts(grid, firstHeader).bank ?? '');
  const [confirmed, setConfirmed] = useState(false);
  const [remember, setRemember] = useState(true);

  const pickHeader = (i: number) => {
    if (i === header) return;
    const next = start.regrid ? start.regrid(i) : grid;
    if (next !== grid) {
      // Keep the tapped row where it was on the screen.
      const at = visibleRows(grid, header).indexOf(i) - top;
      setTop(Math.max(0, visibleRows(next, i).indexOf(i) - Math.max(0, at)));
    }
    setGrid(next);
    setHeader(i);
    setDraft(guessLayout(next, i));
    setConfirmed(false);
    if (!bank.trim()) setBank(statementFacts(next, i).bank ?? '');
  };

  const columnCount = useMemo(() => {
    let n = 0;
    for (const row of grid.slice(0, Math.min(grid.length, header + 200))) {
      for (let k = (row?.length ?? 0) - 1; k >= n; k--) if (cellText(row[k]) !== '') { n = k + 1; break; }
    }
    return Math.min(Math.max(n, 1), BANK_PROFILE_LIMITS.cells);
  }, [grid, header]);

  /** Each column's heading and its first value below the heading row. */
  const options = useMemo(() => Array.from({ length: columnCount }, (_, k) => {
    const heading = cellText(grid[header]?.[k]);
    const sample = columnCells(grid, header, k, 40).map(showCell).find(Boolean) ?? '';
    return { k, label: `${columnLetter(k)} · ${heading ? heading.slice(0, 28) : 'no heading'}`, sample };
  }), [grid, header, columnCount]);

  const layout = useMemo(() => completeLayout(draft), [draft]);
  const read = useMemo(() => (layout ? readStatement(grid, header, layout) : null), [grid, header, layout]);
  const facts = useMemo(() => statementFacts(grid, header), [grid, header]);
  const fits = read ? headingFits(grid, header, read.rows) : false;
  const shared = sharedColumns(draft);
  const dateOrder = useMemo(
    () => (draft.columns.date === undefined ? null : guessDateOrder(columnCells(grid, header, draft.columns.date))),
    [grid, header, draft.columns.date],
  );
  const cleanBank = cleanProfileName(bank);
  const status = read?.proof.status;
  const ready = !!layout && !!read && fits && !!cleanBank && (status === 'proved' || (status === 'confirm' && confirmed));

  const setColumn = (key: ColumnKey, value: string) => {
    setConfirmed(false);
    setDraft(d => {
      const columns = { ...d.columns };
      if (value === '') delete columns[key]; else columns[key] = Number(value);
      const next = { ...d, columns };
      if (key === 'date' && value !== '') {
        const order = guessDateOrder(columnCells(grid, header, Number(value)));
        return { ...next, dates: order.order, datesSure: order.sure };
      }
      return next;
    });
  };

  const setMode = (mode: AmountMode) => {
    setConfirmed(false);
    setDraft(d => {
      const c = { ...d.columns };
      if (mode === 'split') {
        if (c.out === undefined && c.amount !== undefined) c.out = c.amount;
        delete c.amount;
        delete c.drcr;
      } else {
        if (c.amount === undefined) c.amount = c.out ?? c.in;
        delete c.out;
        delete c.in;
        if (mode === 'signed') delete c.drcr;
      }
      return { ...d, amounts: mode, columns: c };
    });
  };

  // Which role each column has, for the preview's column letters.
  const roleOf = new Map<number, string>();
  for (const [key, v] of Object.entries(draft.columns) as [ColumnKey, number][]) {
    if (v !== undefined && !roleOf.has(v)) roleOf.set(v, ROLE_SHORT[key]);
  }

  const visible = useMemo(() => visibleRows(grid, header), [grid, header]);
  const shown = visible.slice(top, top + PREVIEW_ROWS);
  const firstRow = read?.rows[0];

  /** A column's first value in the rows read (or under the heading row, before any are). */
  const sampleOf = (k: number): string =>
    (read && read.rows.length > 0
      ? read.rows.slice(0, 40).map(r => showCell(grid[r.line]?.[k])).find(Boolean)
      : options[k]?.sample) ?? '';

  const pick = (key: ColumnKey, required: boolean, note?: React.ReactNode, extra?: React.ReactNode) => {
    const id = `setup-${key}`;
    const value = draft.columns[key];
    const sample = value === undefined ? '' : sampleOf(value);
    return (
      <div key={key} className="min-w-0">
        <Label htmlFor={id}>{ROLE_LONG[key]}{required ? '' : key === 'balance' ? ' (strongly suggested)' : ' (optional)'}</Label>
        <select
          id={id}
          value={value === undefined ? '' : String(value)}
          onChange={e => setColumn(key, e.target.value)}
          aria-invalid={shared.includes(key) || undefined}
          className={`${fieldClass} appearance-none ${shared.includes(key) ? 'ring-2 ring-[color:var(--amber-2)]' : ''}`}
        >
          <option value="">{required ? 'Choose a column' : key === 'drcr' ? 'In the amount itself ("500.00 Dr")' : 'None'}</option>
          {options.map(o => <option key={o.k} value={o.k}>{o.label}</option>)}
        </select>
        {(note || sample) && (
          <p className="text-[11px] text-muted-taupe mt-1 leading-snug truncate">{note ?? <>For example, {sample}</>}</p>
        )}
        {extra}
      </div>
    );
  };

  // ── The check ──
  let tone: 'ok' | 'info' | 'warn' | 'muted' = 'muted';
  let headline = 'Choose the columns';
  let detail: React.ReactNode = 'Date, Description and the money columns. Wall·ette reads every row as you choose and checks it.';
  const proof = read?.proof;
  if (!layout) {
    if (shared.length) {
      tone = 'warn';
      headline = 'One column, two jobs';
      detail = `${shared.map(k => ROLE_LONG[k]).join(' and ')} use the same column. Each needs its own.`;
    }
  } else if (proof && proof.status === 'empty') {
    tone = 'warn';
    headline = 'No rows read';
    const why = read!.unreadable[0];
    detail = why ? <>Row {why.line + 1} {WHY[why.why]}</> : 'Check the heading row, the Date column and the money columns.';
  } else if (proof && !fits) {
    tone = 'warn';
    headline = 'Is that the heading row?';
    detail = 'Tap the row that names the columns, right above the first transaction.';
  } else if (proof && read) {
    const b = proof.breaks;
    if (proof.status === 'proved') {
      tone = 'ok';
      headline = 'Every row adds up';
      detail = proof.basis === 'balances'
        ? `Each row's balance follows from the one before it, to the paisa${proof.closingOff === 0 ? ', ending at the closing balance the statement prints' : ''}.`
        : 'The opening balance plus every row gives the closing balance the statement prints, to the paisa.';
    } else if (proof.status === 'confirm') {
      tone = 'info';
      headline = 'Check the totals against your statement';
      detail = "Without a balance column Wall·ette can't check the rows itself. If the statement has one, choose it under Balance.";
    } else if (b) {
      tone = 'warn';
      headline = `Row ${b.line + 1} doesn't add up`;
      const move = Math.round((b.printed - b.before) * 100);
      const flipped = move === -Math.round(b.change * 100) && move !== 0;
      const hint = flipped
        ? draft.amounts === 'split' ? 'Money out and Money in look swapped.'
          : draft.amounts === 'drcr' ? 'Dr and Cr look the wrong way round.'
            : 'Its sign looks the wrong way round. If money out has no minus, choose Amount and Dr/Cr.'
        : 'Check the money columns and Balance.';
      detail = (
        <>
          {showDay(b.date)}, {b.narration || 'no description'}: the balance before it is {money(b.before)} and the row {b.change < 0 ? 'takes' : 'adds'} {money(Math.abs(b.change))}, so it should be {money(b.expected)}; the statement says {money(b.printed)}. {hint}
        </>
      );
    } else if (proof.unread > 0) {
      tone = 'warn';
      const first = read.unreadable[0];
      headline = proof.unread === 1 ? "One row can't be read" : `${proof.unread} rows can't be read`;
      detail = <>Row {first.line + 1} {WHY[first.why]}</>;
    } else if (proof.closingOff) {
      tone = 'warn';
      headline = "The rows don't reach the closing balance";
      detail = proof.basis === 'balances'
        ? `They end at ${money(proof.closing ?? 0)}; the statement prints ${money(proof.printed.closing ?? 0)}.`
        : `The opening balance plus every row is ${money(Math.abs(proof.closingOff))} ${proof.closingOff > 0 ? 'more' : 'less'} than the closing balance the statement prints.`;
    }
  }

  const toneBox = tone === 'ok' ? 'bg-sage-light/40 border-sage/25' : tone === 'info' ? 'bg-ocean-light/50 border-ocean/20' : tone === 'warn' ? 'caution' : 'bg-white/70 border-black/[0.04]';
  const toneIcon = tone === 'ok' ? 'check_circle' : tone === 'info' ? 'info' : tone === 'warn' ? 'error' : 'pending';
  const toneMark = tone === 'ok' ? 'text-sage' : tone === 'info' ? 'text-ocean' : tone === 'warn' ? 'caution-mark' : 'text-muted-taupe';

  const done = () => {
    if (!ready || !layout || !read) return;
    onDone({ grid, header, layout, bank: cleanBank, read, last4: facts.last4, remember: canSave && remember });
  };

  return (
    <div className="animate-slide-up">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-premium-charcoal text-lg font-display font-bold">Set up this bank</h3>
          <p className="text-muted-taupe text-[13px] leading-relaxed mt-1">
            Wall·ette doesn't know this statement's layout yet. Show it which column is which, once. It reads every row your way and checks them against the statement's own balances before anything is added.
          </p>
        </div>
        <button onClick={onCancel} className="shrink-0 text-rose text-[13px] font-semibold pt-1">Cancel</button>
      </div>

      {start.note && (
        <p className="mt-4 p-3 rounded-2xl bg-ocean-light/60 border border-ocean/20 text-[12px] text-premium-charcoal leading-relaxed" role="status">{start.note}</p>
      )}

      {/* 1. The heading row */}
      <section aria-labelledby="setup-rows" className="mt-6">
        <h4 id="setup-rows" className="text-[15px] font-semibold text-premium-charcoal">The heading row</h4>
        <p className="text-[12px] text-muted-taupe mt-0.5">Tap the row that names the columns.</p>
        <div className="mt-2.5 rounded-2xl bg-white shadow-soft border border-black/[0.04] overflow-x-auto overscroll-x-contain">
          <table className="text-[11px] tabular-nums border-separate border-spacing-0 min-w-full">
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 bg-white px-2 py-1.5 text-left text-muted-taupe font-semibold"><span className="sr-only">Row</span></th>
                {Array.from({ length: columnCount }, (_, k) => (
                  <th key={k} scope="col" className="px-2 py-1.5 text-left font-semibold text-muted-taupe whitespace-nowrap align-bottom">
                    {columnLetter(k)}
                    {roleOf.has(k) && <span className="block text-[10px] text-sage font-bold">{roleOf.get(k)}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map(i => {
                const row = grid[i];
                const isHead = i === header;
                return (
                  <tr
                    key={i}
                    onClick={() => pickHeader(i)}
                    className={`cursor-pointer ${isHead ? 'bg-sage-light font-semibold text-premium-charcoal' : i < header ? 'text-muted-taupe/70' : 'text-premium-charcoal'} hover:bg-sage-light/50`}
                  >
                    <th scope="row" className={`sticky left-0 px-2 py-1.5 text-left font-normal border-t border-black/[0.04] ${isHead ? 'bg-sage-light' : 'bg-white'}`}>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="setup-heading-row"
                          checked={isHead}
                          onChange={() => pickHeader(i)}
                          className="w-3.5 h-3.5 accent-[var(--sage)]"
                          aria-label={`Row ${i + 1} is the heading row`}
                        />
                        <span aria-hidden="true">{i + 1}</span>
                      </label>
                    </th>
                    {Array.from({ length: columnCount }, (_, k) => {
                      const text = showCell(row?.[k]);
                      return (
                        <td key={k} title={text || undefined} className="px-2 py-1.5 whitespace-nowrap max-w-[10rem] truncate border-t border-black/[0.04]">
                          {text}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex justify-between mt-1.5">
          <button
            onClick={() => setTop(t => Math.max(0, t - 6))}
            disabled={top === 0}
            className="text-[12px] font-semibold text-sage disabled:opacity-0 py-1"
          >
            Earlier rows
          </button>
          <button
            onClick={() => setTop(t => Math.min(Math.max(0, visible.length - PREVIEW_ROWS), t + 6))}
            disabled={top + PREVIEW_ROWS >= visible.length}
            className="text-[12px] font-semibold text-sage disabled:opacity-0 py-1"
          >
            Later rows
          </button>
        </div>
      </section>

      {/* 2. Which column is which */}
      <section aria-labelledby="setup-columns" className="mt-5">
        <h4 id="setup-columns" className="text-[15px] font-semibold text-premium-charcoal">Which column is which</h4>
        <div className="mt-2.5 bg-white rounded-3xl shadow-soft border border-black/[0.02] p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          {pick('date', true, firstRow ? <>First row reads as {showDay(firstRow.date)}</> : undefined, dateOrder?.numeric && (
            <div role="radiogroup" aria-label="How the dates are written" className="mt-2">
              <div className="bg-premium-charcoal/[0.06] shadow-pressed rounded-full p-1 flex gap-1">
                {(['dmy', 'mdy'] as const).map(o => (
                  <button
                    key={o}
                    type="button"
                    role="radio"
                    aria-checked={draft.dates === o}
                    onClick={() => { setConfirmed(false); setDraft(d => ({ ...d, dates: o })); }}
                    className={`flex-1 py-1.5 rounded-full text-[12px] font-semibold transition-all ${draft.dates === o ? 'bg-white shadow-soft text-premium-charcoal' : 'text-muted-taupe'}`}
                  >
                    {o === 'dmy' ? 'Day first (31/12)' : 'Month first (12/31)'}
                  </button>
                ))}
              </div>
              {draft.datesSure && <p className="text-[11px] text-muted-taupe mt-1">The statement's dates settle it.</p>}
            </div>
          ))}
          {pick('narration', true)}
          {pick('narration2', false)}
          <div className="hidden md:block" aria-hidden="true" />

          <div className="md:col-span-2">
            <p id="setup-money" className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">How money is shown</p>
            <div role="radiogroup" aria-labelledby="setup-money" className="grid grid-cols-3 gap-1.5">
              {MODES.map(({ mode, label, sub }) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={draft.amounts === mode}
                  onClick={() => setMode(mode)}
                  className={`rounded-2xl px-2.5 py-2 text-left transition-all border ${draft.amounts === mode ? 'bg-sage text-white border-sage shadow-soft' : 'bg-zen-bg text-premium-charcoal border-black/[0.06]'}`}
                >
                  <span className="block text-[12px] font-semibold leading-tight">{label}</span>
                  <span className={`block text-[10px] leading-snug mt-0.5 ${draft.amounts === mode ? 'text-white/85' : 'text-muted-taupe'}`}>{sub}</span>
                </button>
              ))}
            </div>
          </div>
          {draft.amounts === 'split' && <>{pick('out', true)}{pick('in', true)}</>}
          {draft.amounts !== 'split' && pick('amount', true)}
          {draft.amounts === 'drcr' && pick('drcr', false)}
          {pick('balance', false)}
          {pick('ref', false)}
        </div>
      </section>

      {/* 3. The check */}
      <section aria-labelledby="setup-check" className="mt-5">
        <h4 id="setup-check" className="text-[15px] font-semibold text-premium-charcoal">The check</h4>
        <div className={`mt-2.5 rounded-3xl border p-4 ${toneBox}`} aria-live="polite">
          <p className="flex items-start gap-2 text-[14px] font-semibold text-premium-charcoal">
            <span className={`material-symbols-outlined text-[20px] shrink-0 ${toneMark}`} aria-hidden="true">{toneIcon}</span>
            {headline}
          </p>
          <p className={`text-[12px] leading-relaxed mt-1 ${tone === 'warn' ? 'caution-ink' : 'text-premium-charcoal'}`}>{detail}</p>
          {proof && proof.count > 0 && (
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12px]">
              <div className="col-span-2">
                <dt className="text-muted-taupe">Rows read</dt>
                <dd className="font-semibold text-premium-charcoal">
                  {proof.count.toLocaleString('en-IN')}{proof.from && proof.to ? `, ${showDay(proof.from)} to ${showDay(proof.to)}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-muted-taupe">Money in</dt>
                <dd className="font-semibold text-premium-charcoal tabular-nums">{money(proof.moneyIn)} <span className="font-normal text-muted-taupe">({proof.inCount})</span></dd>
              </div>
              <div>
                <dt className="text-muted-taupe">Money out</dt>
                <dd className="font-semibold text-premium-charcoal tabular-nums">{money(proof.moneyOut)} <span className="font-normal text-muted-taupe">({proof.outCount})</span></dd>
              </div>
              {proof.opening !== null && (
                <div>
                  <dt className="text-muted-taupe">Opening balance</dt>
                  <dd className="font-semibold text-premium-charcoal tabular-nums">{money(proof.opening)}</dd>
                </div>
              )}
              {proof.closing !== null && (
                <div>
                  <dt className="text-muted-taupe">Closing balance</dt>
                  <dd className="font-semibold text-premium-charcoal tabular-nums">{money(proof.closing)}</dd>
                </div>
              )}
            </dl>
          )}
          {status === 'confirm' && fits && (
            <label className="mt-3 flex items-start gap-2.5 p-3 rounded-2xl bg-white/80 border border-ocean/20 cursor-pointer">
              <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[var(--sage)] shrink-0" />
              <span className="text-[12px] text-premium-charcoal leading-snug">
                These match my statement's totals{proof && proof.unread > 0 ? `, and the ${proof.unread === 1 ? "row that can't be read isn't" : `${proof.unread} rows that can't be read aren't`} a transaction` : ''}.
              </span>
            </label>
          )}
        </div>
      </section>

      {/* 4. The bank */}
      <section aria-labelledby="setup-bank-title" className="mt-5">
        <h4 id="setup-bank-title" className="sr-only">The bank</h4>
        <Label htmlFor="setup-bank">Bank</Label>
        <input
          id="setup-bank"
          list="setup-bank-names"
          value={bank}
          onChange={e => setBank(e.target.value)}
          maxLength={BANK_PROFILE_LIMITS.name}
          placeholder="The bank's name"
          autoComplete="off"
          className={pageFieldClass}
        />
        <datalist id="setup-bank-names">
          {BANKS.map(b => <option key={b} value={b} />)}
        </datalist>
        <p className="text-[12px] text-muted-taupe mt-1.5 leading-snug">
          {facts.last4
            ? `Account ending ${facts.last4}, from the statement. Its rows go to that account.`
            : "The statement doesn't show its account number, so you'll choose the account next."}
        </p>
        {canSave && (
          <label className="mt-3 flex items-start gap-2.5 cursor-pointer">
            <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[var(--sage)] shrink-0" />
            <span className="text-[12px] text-premium-charcoal leading-snug">
              <b>Remember this set-up</b> for {cleanBank || 'this bank'}'s next statements. Only the layout is saved, which column is which: no rows, amounts or names.
            </span>
          </label>
        )}
      </section>

      <button onClick={done} disabled={!ready} className={`${primaryButton} mt-6`}>
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">check</span>
        Use this set-up
      </button>
      {!ready && layout && read && fits && status !== 'broken' && status !== 'empty' && (
        <p className="text-[11px] text-muted-taupe text-center mt-2">
          {!cleanBank ? "Add the bank's name to go on." : status === 'confirm' && !confirmed ? 'Tick that the totals match to go on.' : ''}
        </p>
      )}
    </div>
  );
};

export default BankSetup;
