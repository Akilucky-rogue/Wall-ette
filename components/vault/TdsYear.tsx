import React, { useId, useMemo, useState } from 'react';
import { useWallet } from '../../context/WalletContext';
import { TDS_KIND_NAME, heldTds, type TdsKind } from '../../services/ledger/tds';
import { yearDays } from '../../services/ledger/terms';
import { localDay } from '../../utils/dates';
import { toBase, toShown, inputDigits } from '../../utils/currencyUtils';
import { Sheet, fieldClass, primaryButton } from '../hub/common';

/** The kinds a Form 16 or 16A gives, in the order they're asked. */
const KINDS: readonly TdsKind[] = ['salary', 'interest', 'dividend', 'rent', 'fees'];

/** "2026-27" for the financial year a day falls in, and the one before it. */
function years(today: string): string[] {
  const y = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0);
  const name = (a: number) => `${a}-${String(a + 1).slice(2)}`;
  return [name(y), name(y - 1)];
}

/**
 * TDS for a year (the owner, 3 Dec 2026: "typed on an entry or for the
 * year, plus the AIS"): what a Form 16 or 16A says was taken off, by kind of
 * income. The books gross the income up by what entries don't hold already,
 * on the year's last day (today, in a year not over); an AIS read at Import
 * counts instead of what's typed. From Update values (Vault › Net worth).
 */
const TdsYear: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { book, ledgerSettings, saveTypedTds, formatWhole, shownRate, shownCurrency } = useWallet();
  const id = useId();
  const today = localDay();
  const choices = years(today);
  const [year, setYear] = useState(choices[0]);
  const typed = (kind: TdsKind) => ledgerSettings.tds.find(t => t.year === year && t.kind === kind && t.source === 'typed')?.tds ?? 0;
  const ais = (kind: TdsKind) => ledgerSettings.tds.find(t => t.year === year && t.kind === kind && t.source === 'ais');
  const digits = inputDigits(shownCurrency, shownRate);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const value = (kind: TdsKind) => draft[`${year}|${kind}`] ?? (typed(kind) > 0 ? String(toShown(typed(kind), shownRate, digits)) : '');
  // What entries hold already for the year, by kind (TDS typed on an entry, an FD's advice).
  const held = useMemo(() => {
    const days = yearDays(year);
    return Object.fromEntries(KINDS.map(k => [k, heldTds(book.postings, year, k, days) / 100])) as Record<TdsKind, number>;
  }, [book, year]);
  const [saved, setSaved] = useState(false);
  const save = () => {
    for (const kind of KINDS) {
      const raw = draft[`${year}|${kind}`];
      if (raw === undefined) continue;
      const n = parseFloat(raw);
      saveTypedTds(year, kind, raw.trim() === '' || !(n > 0) ? 0 : toBase(n, shownRate));
    }
    setDraft({});
    setSaved(true);
  };
  const changed = KINDS.some(k => draft[`${year}|${k}`] !== undefined);

  return (
    <Sheet title="TDS for a year" icon="receipt_long" onClose={onClose}>
      <p className="text-[13px] text-muted-taupe leading-snug -mt-2 mb-4">
        What a Form 16 or 16A says was taken off before the money reached you. Income counts before it; the TDS is a
        credit against the year's tax. An AIS read at Import counts instead.
      </p>
      <label htmlFor={`${id}-y`} className="block text-[12px] font-semibold text-muted-taupe mb-1">Financial year</label>
      <select id={`${id}-y`} value={year} onChange={e => { setYear(e.target.value); setSaved(false); }} className={`${fieldClass} mb-4`}>
        {choices.map(y => <option key={y} value={y}>FY {y.replace('-', '–')}</option>)}
      </select>
      <ul className="space-y-3">
        {KINDS.map(kind => {
          const fromAis = ais(kind);
          return (
            <li key={kind}>
              <label htmlFor={`${id}-${kind}`} className="block text-[14px] font-semibold text-premium-charcoal">TDS on {TDS_KIND_NAME[kind].toLowerCase()}</label>
              <p className="text-[11px] text-muted-taupe mb-1">
                {fromAis ? `Your AIS says ${formatWhole(fromAis.tds)}: that counts.` : held[kind] > 0 ? `Entries hold ${formatWhole(held[kind])} already; the rest is added.` : 'None in your entries yet.'}
              </p>
              <input
                id={`${id}-${kind}`}
                type="number"
                inputMode="decimal"
                min="0"
                value={value(kind)}
                onChange={e => { setDraft(d => ({ ...d, [`${year}|${kind}`]: e.target.value })); setSaved(false); }}
                placeholder="0"
                disabled={!!fromAis}
                className={`${fieldClass} disabled:opacity-50`}
              />
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={save} disabled={!changed} className={`${primaryButton} mt-5`}>Save</button>
      {saved && <p role="status" className="mt-2 text-[12px] text-sage text-center">Saved. Net worth and the tax pack count it.</p>}
    </Sheet>
  );
};

export default TdsYear;
