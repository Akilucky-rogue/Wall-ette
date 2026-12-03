import React, { useMemo, useState } from 'react';
import { useWallet } from '../../context/WalletContext';
import { balances } from '../../services/ledger/engine';
import { emiOf, loanSchedule, type DepositTerms, type LoanTerms } from '../../services/ledger/terms';
import { loanOf } from '../../services/ledger/evidence';
import { localDay } from '../../utils/dates';
import { Segmented } from '../ui/Paper';
import { Sheet, fieldClass, primaryButton } from '../hub/common';
import { dayName } from './vaultMonth';

const newId = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const clean = (v: string) => { const x = v.replace(/[^\d.]/g, ''); return /^\d*\.?\d{0,2}$/.test(x) ? x : null; };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayBefore = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

/**
 * A loan's or a deposit's terms, given once (the owner, 3 Dec 2026). A
 * loan's (amount, yearly rate, months, first EMI) make its schedule: each
 * EMI still waiting after 45 days is split by it, Estimated, until the
 * lender's numbers replace it. A deposit's (amount, rate, start, maturity)
 * add its interest month by month and split its maturity. With nothing in
 * the books before them, the loan's balance by the schedule (or the deposit
 * as placed) is set as its value, so net worth has it.
 */
const TermsSheet: React.FC<{
  kind: 'loan' | 'deposit';
  /** The ledger account: 'liability:homeLoan:…', 'asset:holding:bankFd:…'. */
  account: string;
  label: string;
  onClose: () => void;
}> = ({ kind, account, label, onClose }) => {
  const { ledgerSettings, saveLoanTerms, saveDepositTerms, saveValuation, book, transactions, bookingOf, formatWhole } = useWallet();
  const loanHad = ledgerSettings.loans.find(l => l.account === account);
  const depositHad = ledgerSettings.deposits.find(d => d.account === account);
  const [amount, setAmount] = useState(String((kind === 'loan' ? loanHad?.principal : depositHad?.principal) ?? ''));
  const [rate, setRate] = useState(String((kind === 'loan' ? loanHad?.rate : depositHad?.rate) ?? ''));
  const [months, setMonths] = useState(String(loanHad?.months ?? ''));
  const [first, setFirst] = useState(loanHad?.firstEmi ?? '');
  const [emi, setEmi] = useState(loanHad?.emi ? String(loanHad.emi) : '');
  const [start, setStart] = useState(depositHad?.start ?? '');
  const [maturity, setMaturity] = useState(depositHad?.maturity ?? '');
  const [compounding, setCompounding] = useState<'quarterly' | 'simple'>(depositHad?.compounding ?? 'quarterly');

  const n = (s: string) => parseFloat(s);
  const loan: LoanTerms | null = kind === 'loan' && n(amount) > 0 && n(rate) >= 0 && n(rate) <= 60 && n(months) >= 1 && DAY.test(first)
    ? { id: loanHad?.id ?? newId('loan'), account, label, principal: n(amount), rate: n(rate), months: Math.round(n(months)), firstEmi: first, ...(n(emi) > 0 ? { emi: n(emi) } : {}) }
    : null;
  const deposit: DepositTerms | null = kind === 'deposit' && n(amount) > 0 && n(rate) >= 0 && n(rate) <= 30 && DAY.test(start) && DAY.test(maturity) && maturity > start
    ? { id: depositHad?.id ?? newId('dep'), account, label, principal: n(amount), rate: n(rate), start, maturity, ...(compounding === 'simple' ? { compounding } : {}) }
    : null;

  // What the schedule says is owed today, and whether the books hold the loan yet.
  const today = localDay();
  const owedToday = useMemo(() => {
    if (!loan) return null;
    const rows = loanSchedule(loan).filter(r => r.due <= today);
    return rows.length ? rows[rows.length - 1].balance : loan.principal;
  }, [loan, today]);

  const save = () => {
    if (kind === 'loan' && loan) {
      saveLoanTerms(account, loan);
      // Nothing in the books for the loan before its first EMI here: set what was owed then, by the schedule.
      const emis = transactions.filter(t => {
        const b = bookingOf(t);
        return !!b && (b.field === 'OUT-071' || b.field === 'OUT-072') && loanOf(t, b).key === account;
      }).map(t => t.date.slice(0, 10));
      const moved = book.postings.find(p => p.account.key === account)?.date;
      const firstHere = [...emis, ...(moved ? [moved] : [])].sort()[0] ?? today;
      const before = dayBefore(firstHere);
      const held = balances(book.postings, before).get(account) ?? 0;
      if (held === 0 && !ledgerSettings.valuations.some(v => v.account === account)) {
        const rows = loanSchedule(loan).filter(r => r.due <= before);
        const owed = rows.length ? rows[rows.length - 1].balance : loan.principal;
        if (owed > 0) saveValuation({ id: newId('val'), account, label, value: owed, date: before, basis: 'estimate' });
      }
    }
    if (kind === 'deposit' && deposit) {
      saveDepositTerms(account, deposit);
      // Placed before your statements: the deposit as placed, on its start day.
      const held = balances(book.postings, deposit.start).get(account) ?? 0;
      if (held === 0 && !ledgerSettings.valuations.some(v => v.account === account)) {
        saveValuation({ id: newId('val'), account, label, value: deposit.principal, date: deposit.start, basis: 'estimate' });
      }
    }
    onClose();
  };
  const remove = () => {
    if (kind === 'loan') saveLoanTerms(account, null);
    else saveDepositTerms(account, null);
    onClose();
  };

  const input = (id: string, labelText: string, value: string, set: (v: string) => void, placeholder = '', mode: 'decimal' | 'numeric' = 'decimal') => (
    <label className="block">
      <span className="block text-[12px] font-semibold text-premium-charcoal mb-1">{labelText}</span>
      <input id={id} type="text" inputMode={mode} value={value} placeholder={placeholder} onChange={e => { const v = clean(e.target.value); if (v !== null) set(v); }} className={`${fieldClass} tabular-nums`} />
    </label>
  );
  const date = (id: string, labelText: string, value: string, set: (v: string) => void) => (
    <label className="block">
      <span className="block text-[12px] font-semibold text-premium-charcoal mb-1">{labelText}</span>
      <input id={id} type="date" value={value} onChange={e => set(e.target.value)} className={fieldClass} />
    </label>
  );

  return (
    <Sheet title={kind === 'loan' ? 'Loan details' : 'Deposit details'} icon={kind === 'loan' ? 'account_balance' : 'savings'} onClose={onClose}>
      <p className="text-[13px] text-muted-taupe leading-snug -mt-2 mb-4">
        {label}.{' '}
        {kind === 'loan'
          ? "Once, from the loan's letter or app: each EMI still waiting after 45 days is then split into interest and principal by its schedule, as an estimate the lender's statement can replace."
          : "Once, from the deposit's receipt: its interest is added month by month, and its maturity is split by these terms after 45 days, as an estimate the bank's advice can replace."}
      </p>
      {kind === 'loan' ? (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            {input('t-amount', 'Amount lent', amount, setAmount, '0')}
            {input('t-rate', 'Yearly rate, %', rate, setRate, '8.5')}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {input('t-months', 'Months', months, setMonths, '240', 'numeric')}
            {date('t-first', 'First EMI', first, setFirst)}
          </div>
          {input('t-emi', "EMI, if the lender's differs", emi, setEmi, loan ? String(emiOf(loan.principal, loan.rate, loan.months)) : 'Worked out')}
          {loan && (
            <p className="text-[12px] text-muted-taupe leading-snug" role="status">
              EMI {formatWhole(loan.emi ?? emiOf(loan.principal, loan.rate, loan.months))}; by the schedule, {formatWhole(owedToday ?? 0)} is owed on {dayName(today)}.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            {input('t-amount', 'Amount placed', amount, setAmount, '0')}
            {input('t-rate', 'Yearly rate, %', rate, setRate, '7.1')}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {date('t-start', 'Placed on', start, setStart)}
            {date('t-maturity', 'Matures on', maturity, setMaturity)}
          </div>
          <Segmented
            label="How interest is worked out"
            value={compounding}
            onChange={setCompounding}
            options={[{ value: 'quarterly', label: 'Compounded quarterly' }, { value: 'simple', label: 'Simple interest' }]}
          />
        </div>
      )}
      <button type="button" disabled={kind === 'loan' ? !loan : !deposit} onClick={save} className={`${primaryButton} mt-4`}>Save the details</button>
      {(loanHad || depositHad) && (
        <button type="button" onClick={remove} className="w-full mt-2 text-[12px] font-semibold text-muted-taupe underline underline-offset-2">Remove the details</button>
      )}
    </Sheet>
  );
};

export default TermsSheet;
