import React, { useId, useMemo, useState } from 'react';
import { useWallet } from '../../context/WalletContext';
import { balances } from '../../services/ledger/engine';
import type { Valuation } from '../../services/ledger/ledgerSettings';
import { localDay } from '../../utils/dates';
import { Segmented } from '../ui/Paper';
import { Sheet, fieldClass, primaryButton } from '../hub/common';
import { dayName } from './vaultMonth';
import TermsSheet from './TermsSheet';
import TdsYear from './TdsYear';

/** What can be added with a value: things owned, investments held, loans owed. */
const KINDS: readonly { key: string; label: string; group: 'Owned' | 'Investments' | 'Owed' }[] = [
  { key: 'asset:owned:property', label: 'Flat or house', group: 'Owned' },
  { key: 'asset:owned:land', label: 'Land', group: 'Owned' },
  { key: 'asset:owned:building', label: 'Building', group: 'Owned' },
  { key: 'asset:owned:underConstruction', label: 'Property being built', group: 'Owned' },
  { key: 'asset:owned:vehicle', label: 'Vehicle', group: 'Owned' },
  { key: 'asset:owned:jewellery', label: 'Jewellery', group: 'Owned' },
  { key: 'asset:owned:valuable', label: 'Art or another valuable', group: 'Owned' },
  { key: 'asset:owned:business', label: 'A business you own', group: 'Owned' },
  { key: 'asset:owned:other', label: 'Something else', group: 'Owned' },
  { key: 'asset:holding:gold', label: 'Gold', group: 'Investments' },
  { key: 'asset:holding:silver', label: 'Silver', group: 'Investments' },
  { key: 'asset:holding:mutualFund', label: 'Mutual funds', group: 'Investments' },
  { key: 'asset:holding:shares', label: 'Shares', group: 'Investments' },
  { key: 'asset:holding:aif', label: 'AIF', group: 'Investments' },
  { key: 'asset:holding:pms', label: 'PMS', group: 'Investments' },
  { key: 'asset:holding:privateInvestment', label: 'Private investment', group: 'Investments' },
  { key: 'asset:holding:bankFd', label: 'Fixed deposit', group: 'Investments' },
  { key: 'asset:holding:epf', label: 'EPF', group: 'Investments' },
  { key: 'asset:holding:retirement', label: 'PPF', group: 'Investments' },
  { key: 'asset:holding:nps', label: 'NPS', group: 'Investments' },
  { key: 'liability:homeLoan', label: 'Home loan', group: 'Owed' },
  { key: 'liability:propertyLoan', label: 'Loan against property', group: 'Owed' },
  { key: 'liability:vehicleLoan', label: 'Vehicle loan', group: 'Owed' },
  { key: 'liability:personalLoan', label: 'Personal loan', group: 'Owed' },
  { key: 'liability:educationLoan', label: 'Education loan', group: 'Owed' },
  { key: 'liability:goldLoan', label: 'Gold loan', group: 'Owed' },
  { key: 'liability:familyLoan', label: 'Loan from family', group: 'Owed' },
  { key: 'liability:friendLoan', label: 'Loan from a friend', group: 'Owed' },
  { key: 'liability:otherLoan', label: 'Another loan', group: 'Owed' },
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';
const newId = () => `val-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const valued = (key: string) => key.startsWith('asset:holding:') || key.startsWith('asset:owned:') || key.startsWith('liability:');

/**
 * Update values (Vault › Net worth): what something owned is worth, or what's
 * left on a loan, on a day: from a statement (Reconciled) or your estimate
 * (Estimated). The first value of something the books hold nothing of is
 * its opening, as a kind's first CAS is; a later one is a change in value,
 * never cash flow. Something not in your entries yet (a flat, gold, a loan
 * from family) can be added.
 */
const UpdateValues: React.FC<{ focus: string | null; onClose: () => void }> = ({ focus, onClose }) => {
  const { book, ledgerSettings, saveValuation, removeValuation, formatWhole, shownRate } = useWallet();
  const id = useId();
  const today = localDay();
  // What can be valued: everything owned, held or owed the books know, with today's balance and the last value set.
  const items = useMemo(() => {
    const held = balances(book.postings, today);
    const last = new Map<string, Valuation>();
    for (const v of ledgerSettings.valuations) last.set(v.account, v);
    const keys = new Set<string>([...held.keys()].filter(k => valued(k) && (held.get(k) ?? 0) !== 0));
    for (const v of ledgerSettings.valuations) keys.add(v.account);
    return [...keys].map(key => {
      const a = book.accounts.get(key);
      const name = last.get(key)?.label ?? a?.label ?? a?.name.replace(/^(Holding|Asset|Receivable|Liability): /, '') ?? key;
      const paise = held.get(key) ?? 0;
      return { key, name, owed: key.startsWith('liability:'), amount: Math.abs(paise) / 100, last: last.get(key) };
    }).sort((x, y) => (x.owed === y.owed ? y.amount - x.amount : x.owed ? 1 : -1));
  }, [book, ledgerSettings.valuations, today]);

  const [open, setOpen] = useState<string | null>(focus);
  const [adding, setAdding] = useState(false);
  const [terms, setTerms] = useState<{ kind: 'loan' | 'deposit'; account: string; label: string } | null>(null);
  const [tdsOpen, setTdsOpen] = useState(false);
  const money = formatWhole;
  const { loans, deposits } = ledgerSettings;
  // A loan's or a deposit's terms are given here too: a loan's schedule splits its EMIs; a deposit's earns its interest.
  const termsKind = (key: string): 'loan' | 'deposit' | null =>
    key.startsWith('liability:') && !key.startsWith('liability:card') ? 'loan' : /^asset:holding:(bankFd|corporateFd)(:|$)/.test(key) ? 'deposit' : null;

  return (
    <Sheet title="Update values" icon="edit_note" onClose={onClose}>
      <p className="text-[13px] text-muted-taupe leading-snug -mt-2 mb-4">
        What something is worth, or what's left on a loan, on a day. A value changes net worth, never cash flow. Use a
        statement's figure when you have one; otherwise your best estimate.
      </p>
      {items.length === 0 && !adding && (
        <p className="text-[13px] text-premium-charcoal mb-3">Nothing owned or owed is in your entries yet. Add a flat, gold, a loan or anything else below.</p>
      )}
      <ul>
        {items.map(it => (
          <li key={it.key} className="py-3 border-t border-premium-charcoal/[0.06] first:border-t-0">
            <button type="button" onClick={() => setOpen(open === it.key ? null : it.key)} aria-expanded={open === it.key} className="w-full flex items-baseline justify-between gap-3 text-left">
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{it.name}</span>
                <span className="block text-[11px] text-muted-taupe">
                  {it.last ? `${it.last.basis === 'statement' ? 'From a statement' : 'Your value'}, ${dayName(it.last.date)}` : 'From your entries, at cost'}
                </span>
              </span>
              <span className="text-[14px] tabular-nums text-premium-charcoal shrink-0">{it.owed ? '−' : ''}{money(it.amount)}</span>
            </button>
            {open === it.key && termsKind(it.key) && (
              <button
                type="button"
                onClick={() => setTerms({ kind: termsKind(it.key)!, account: it.key, label: it.name })}
                className="mt-3 w-full flex items-center justify-between gap-3 rounded-2xl bg-sage-light/50 px-4 py-3 text-left"
              >
                <span className="text-[13px] text-premium-charcoal">
                  <span className="font-semibold">{termsKind(it.key) === 'loan' ? 'Loan details' : 'Deposit details'}</span>
                  <span className="block text-[11px] text-muted-taupe">
                    {termsKind(it.key) === 'loan'
                      ? (loans.some(l => l.account === it.key) ? 'Its EMIs split by its schedule' : 'Amount, rate and months: EMIs split by themselves')
                      : (deposits.some(d => d.account === it.key) ? 'Its interest is added month by month' : 'Rate and maturity: its interest added as it earns')}
                  </span>
                </span>
                <span className="material-symbols-outlined text-[18px] text-muted-taupe" aria-hidden="true">chevron_right</span>
              </button>
            )}
            {open === it.key && (
              <ValueForm
                idBase={`${id}-${it.key}`}
                owed={it.owed}
                rate={shownRate}
                onSave={(value, date, basis) => { saveValuation({ id: newId(), account: it.key, value, date, basis, ...(it.last?.label ? { label: it.last.label } : {}) }); setOpen(null); }}
                last={it.last}
                onUndo={it.last ? () => removeValuation(it.last!.id) : undefined}
              />
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <AddForm idBase={`${id}-add`} rate={shownRate} onDone={() => setAdding(false)} onSave={v => { saveValuation(v); setAdding(false); }} />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="mt-3 w-full py-3 rounded-2xl border border-dashed border-sage/40 text-sage text-[14px] font-semibold">
          Add something you own or owe
        </button>
      )}
      {/* The year's TDS (a Form 16's): a tax credit, and income counted before it. */}
      <button type="button" onClick={() => setTdsOpen(true)} className="mt-3 w-full flex items-center justify-between gap-3 rounded-2xl bg-sage-light/50 px-4 py-3 text-left">
        <span className="text-[13px] text-premium-charcoal">
          <span className="font-semibold">TDS for a year</span>
          <span className="block text-[11px] text-muted-taupe">From a Form 16 or 16A; an AIS read at Import counts instead</span>
        </span>
        <span className="material-symbols-outlined text-[18px] text-muted-taupe" aria-hidden="true">chevron_right</span>
      </button>
      {terms && <TermsSheet kind={terms.kind} account={terms.account} label={terms.label} onClose={() => setTerms(null)} />}
      {tdsOpen && <TdsYear onClose={() => setTdsOpen(false)} />}
    </Sheet>
  );
};

const cleanNumber = (v: string) => { const x = v.replace(/[^\d.]/g, ''); return /^\d*\.?\d{0,2}$/.test(x) ? x : null; };

/** A value, its day and where it's from. */
const ValueForm: React.FC<{
  idBase: string;
  owed: boolean;
  rate: number;
  last?: Valuation;
  onSave: (rupees: number, date: string, basis: Valuation['basis']) => void;
  onUndo?: () => void;
}> = ({ idBase, owed, rate, last, onSave, onUndo }) => {
  const [typed, setTyped] = useState('');
  const [date, setDate] = useState(localDay());
  const [basis, setBasis] = useState<Valuation['basis']>('estimate');
  const n = parseFloat(typed);
  const ok = typed !== '' && Number.isFinite(n) && n >= 0 && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= localDay();
  return (
    <div className="mt-3 space-y-2.5">
      <div className="grid grid-cols-2 gap-2.5">
        <label className="block">
          <span className="block text-[12px] font-semibold text-premium-charcoal mb-1">{owed ? 'Left to repay' : 'Worth'}</span>
          <input id={`${idBase}-v`} type="text" inputMode="decimal" value={typed} placeholder="0" onChange={e => { const v = cleanNumber(e.target.value); if (v !== null) setTyped(v); }} className={`${fieldClass} tabular-nums`} />
        </label>
        <label className="block">
          <span className="block text-[12px] font-semibold text-premium-charcoal mb-1">On</span>
          <input id={`${idBase}-d`} type="date" value={date} max={localDay()} onChange={e => setDate(e.target.value)} className={fieldClass} />
        </label>
      </div>
      <Segmented
        label="Where the value is from"
        value={basis}
        onChange={setBasis}
        options={[{ value: 'statement', label: owed ? "Lender's statement" : 'A statement' }, { value: 'estimate', label: 'My estimate' }]}
      />
      <button type="button" disabled={!ok} onClick={() => onSave(Math.round((n / rate) * 100) / 100, date, basis)} className={primaryButton}>Save the value</button>
      {last && onUndo && (
        <button type="button" onClick={onUndo} className="w-full text-[12px] font-semibold text-muted-taupe underline underline-offset-2">
          Remove the value set for {dayName(last.date)}
        </button>
      )}
    </div>
  );
};

/** Something not in your entries yet: what it is, its name, its value. */
const AddForm: React.FC<{ idBase: string; rate: number; onDone: () => void; onSave: (v: Valuation) => void }> = ({ idBase, rate, onDone, onSave }) => {
  const [kind, setKind] = useState(KINDS[0].key);
  const [name, setName] = useState('');
  const owed = kind.startsWith('liability:');
  return (
    <div className="mt-4 pt-4 border-t border-premium-charcoal/[0.08] space-y-2.5">
      <label className="block">
        <span className="block text-[12px] font-semibold text-premium-charcoal mb-1">What it is</span>
        <select id={`${idBase}-k`} value={kind} onChange={e => setKind(e.target.value)} className={fieldClass}>
          {(['Owned', 'Investments', 'Owed'] as const).map(g => (
            <optgroup key={g} label={g === 'Owed' ? 'Loans you owe' : g === 'Owned' ? 'Things you own' : 'Investments'}>
              {KINDS.filter(k => k.group === g).map(k => <option key={k.key} value={k.key}>{k.label}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="block text-[12px] font-semibold text-premium-charcoal mb-1">Its name</span>
        <input id={`${idBase}-n`} type="text" maxLength={40} value={name} placeholder={owed ? 'e.g. Home loan, Andheri flat' : 'e.g. Flat in Andheri'} onChange={e => setName(e.target.value)} className={fieldClass} />
      </label>
      <ValueForm
        idBase={idBase}
        owed={owed}
        rate={rate}
        onSave={(value, date, basis) => {
          const label = name.replace(/\s+/g, ' ').trim() || KINDS.find(k => k.key === kind)!.label;
          onSave({ id: newId(), account: `${kind}:${slug(label)}`, label, value, date, basis });
        }}
      />
      <button type="button" onClick={onDone} className="w-full text-[12px] font-semibold text-muted-taupe">Cancel</button>
    </div>
  );
};

export default UpdateValues;
