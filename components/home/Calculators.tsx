import React, { useState } from 'react';
import { AppScreen } from '../../types';
import PageHeader from '../ui/PageHeader';
import { Card, SectionTitle } from '../ui/Paper';
import { Denim, DenimFigure, DenimLabel, Pocket } from '../ui/Denim';
import Garden from '../ui/Garden';
import { tick } from '../../utils/haptics';
import {
  emergencyFund, emi, leftToSpend, rupees, safe, salaryInHand, savingsGoal, split503020, subscriptionsYearly,
} from '../../services/calculators';

/**
 * Calculate (after 1.9.0): the website's seven money calculators inside the
 * app, on the web and Android. Each opens on the wallet with its answer, the
 * figures to type beside it (under it on phones), and how it's worked out.
 * Entries stay on this screen; nothing is saved.
 */

type CalcId = 'left' | '503020' | 'emergency' | 'subscriptions' | 'goal' | 'emi' | 'salary';

const CALCS: readonly { id: CalcId; name: string; icon: string }[] = [
  { id: 'emi', name: 'EMI', icon: 'request_quote' },
  { id: 'goal', name: 'Savings goal', icon: 'savings' },
  { id: 'emergency', name: 'Emergency fund', icon: 'health_and_safety' },
  { id: '503020', name: '50/30/20 budget', icon: 'pie_chart' },
  { id: 'subscriptions', name: 'Subscriptions', icon: 'subscriptions' },
  { id: 'salary', name: 'Salary in hand', icon: 'payments' },
  { id: 'left', name: 'Left to spend', icon: 'account_balance_wallet' },
];

interface Field { key: string; label: string; unit?: '₹' | '%' | 'months' }

const FIELDS: Record<Exclude<CalcId, 'subscriptions'>, readonly Field[]> = {
  left: [
    { key: 'income', label: 'Money received this month', unit: '₹' },
    { key: 'spent', label: 'Already spent', unit: '₹' },
    { key: 'bills', label: 'Bills still to come', unit: '₹' },
    { key: 'savings', label: 'Savings still to set aside', unit: '₹' },
  ],
  '503020': [{ key: 'income', label: 'Monthly take-home pay', unit: '₹' }],
  emergency: [
    { key: 'expenses', label: 'Essential monthly expenses', unit: '₹' },
    { key: 'months', label: 'Months of cover', unit: 'months' },
    { key: 'saved', label: 'Emergency savings you have', unit: '₹' },
  ],
  goal: [
    { key: 'target', label: 'Target amount', unit: '₹' },
    { key: 'saved', label: 'Already saved for it', unit: '₹' },
    { key: 'months', label: 'Months to go', unit: 'months' },
  ],
  emi: [
    { key: 'principal', label: 'Loan amount', unit: '₹' },
    { key: 'rate', label: 'Interest a year', unit: '%' },
    { key: 'months', label: 'Tenure', unit: 'months' },
  ],
  salary: [
    { key: 'gross', label: 'Gross salary a year (not CTC)', unit: '₹' },
    { key: 'deductions', label: 'Old-regime deductions and exemptions', unit: '₹' },
    { key: 'payroll', label: 'Payroll deductions a year (EPF, professional tax)', unit: '₹' },
  ],
};

const HOW: Record<CalcId, string> = {
  left: 'Money received − spending so far − bills still to come − savings still to set aside. Count a bill or a savings transfer once. Below zero means what you have committed is more than what came in.',
  '503020': 'A starting point, not a rule: needs are essential housing, food and minimum repayments; wants are the rest of your spending; the last 20% goes to savings and extra repayments. Adjust it to your life.',
  emergency: 'Essential expenses × whole months of cover, less what you have already put aside for emergencies. Three to six months is a common example, not advice for you. Inflation and returns are left out.',
  subscriptions: 'Type what is actually charged, taxes included. Monthly amounts are counted 12 times, yearly ones once. No price rises, trials or currency changes are assumed.',
  goal: 'What is still to save ÷ whole months. Equal amounts every month, with no returns, inflation or fees assumed. A goal you have reached needs nothing more.',
  emi: 'A fixed-rate EMI on a reducing balance: EMI = P × r ÷ (1 − (1 + r)^−n), where r is the yearly rate ÷ 1,200; at 0% it is P ÷ n. Processing fees, insurance, prepayments, rate changes and the lender\'s rounding are left out.',
  salary: 'In hand a month = (gross salary − estimated income tax − payroll deductions) ÷ 12. Payroll deductions lower what reaches you under both regimes; they lower old-regime tax only if you also count them under deductions.',
};

const SALARY_RULES = [
  'For 1 April 2026 to 31 March 2027: a resident under 60, salary income only, gross cash salary up to ₹50 lakh. Not a payroll figure, a tax return or advice on which regime to choose.',
  'New regime: ₹75,000 standard deduction; 0% up to ₹4 lakh taxable, then 5%, 10%, 15%, 20% and 25% for each ₹4 lakh after it, 30% above ₹24 lakh. No tax up to ₹12 lakh taxable; just above it, marginal relief keeps the tax to the income above ₹12 lakh.',
  'Old regime: ₹50,000 standard deduction plus the deductions you type; 0% up to ₹2.5 lakh, 5% to ₹5 lakh, 20% to ₹10 lakh, 30% above. No tax up to ₹5 lakh taxable.',
  '4% health and education cess on both. Surcharge, other income, employer NPS, arrears and tax rounding are left out.',
];

/** A typed value: digits and one decimal point, as the keyboard gives them. */
const clean = (s: string) => s.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');

const Calculators: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const [calc, setCalc] = useState<CalcId>('emi');
  // What's typed, per calculator, so switching back finds it as it was.
  const [typed, setTyped] = useState<Partial<Record<CalcId, Record<string, string>>>>({});
  const [subs, setSubs] = useState<{ id: number; name: string; amount: string; yearly: boolean }[]>([
    { id: 1, name: '', amount: '', yearly: false },
  ]);
  const [nextSub, setNextSub] = useState(2);
  const v = (key: string) => safe(typed[calc]?.[key]);
  const set = (key: string, value: string) =>
    setTyped(old => ({ ...old, [calc]: { ...(old[calc] ?? {}), [key]: clean(value) } }));

  // The answer: the key figure on the wallet, a line under it, and two pockets.
  let label = '';
  let figure: string | null = null;
  let line = '';
  let pockets: { label: string; icon: string; value: string; note?: string }[] = [];
  if (calc === 'left') {
    const left = leftToSpend(v('income'), v('spent'), v('bills'), v('savings'));
    label = 'Left to spend';
    figure = rupees(left);
    line = left < 0 ? 'What you have committed is more than what came in' : 'Until your next pay';
    pockets = [
      { label: 'Received', icon: 'south_west', value: rupees(v('income')) },
      { label: 'Committed', icon: 'north_east', value: rupees(v('spent') + v('bills') + v('savings')), note: 'Spent, bills and savings' },
    ];
  } else if (calc === '503020') {
    const [needs, wants, savings] = split503020(v('income'));
    label = 'Needs · 50%';
    figure = rupees(needs);
    line = `Of ${rupees(v('income'))} a month`;
    pockets = [
      { label: 'Wants · 30%', icon: 'shopping_bag', value: rupees(wants) },
      { label: 'Savings · 20%', icon: 'savings', value: rupees(savings), note: 'Or extra repayments' },
    ];
  } else if (calc === 'emergency') {
    const { target, toBuild } = emergencyFund(v('expenses'), v('months'), v('saved'));
    const months = Math.floor(v('months'));
    label = 'Your emergency buffer';
    figure = rupees(target);
    line = `${months} ${months === 1 ? 'month' : 'months'} of essential expenses`;
    pockets = [
      { label: 'Still to build', icon: 'trending_up', value: rupees(toBuild) },
      { label: 'Already saved', icon: 'shield', value: rupees(v('saved')) },
    ];
  } else if (calc === 'subscriptions') {
    const items = subs.map(s => ({ amount: safe(s.amount), yearly: s.yearly }));
    const yearly = subscriptionsYearly(items);
    const counted = items.filter(i => i.amount > 0).length;
    label = 'Every year';
    figure = rupees(yearly);
    line = `${counted} ${counted === 1 ? 'subscription' : 'subscriptions'}`;
    pockets = [
      { label: 'A month', icon: 'calendar_month', value: rupees(yearly / 12), note: 'On average' },
      { label: 'Monthly ones', icon: 'autorenew', value: rupees(items.filter(i => !i.yearly).reduce((s, i) => s + i.amount, 0)), note: 'Charged each month' },
    ];
  } else if (calc === 'goal') {
    const monthly = savingsGoal(v('target'), v('saved'), v('months'));
    const remaining = Math.max(0, v('target') - v('saved'));
    label = 'Put aside a month';
    figure = monthly === null ? null : rupees(monthly);
    line = monthly === null ? 'Type how many months are left' : remaining === 0 ? 'You have reached it' : `For ${Math.floor(v('months'))} ${Math.floor(v('months')) === 1 ? 'month' : 'months'}`;
    pockets = [
      { label: 'Still to save', icon: 'flag', value: rupees(remaining) },
      { label: 'Target', icon: 'savings', value: rupees(v('target')) },
    ];
  } else if (calc === 'emi') {
    const months = Math.floor(v('months'));
    const payment = emi(v('principal'), v('rate'), months);
    label = 'EMI a month';
    figure = payment === null ? null : rupees(payment);
    line = payment === null ? 'Type the tenure in months' : `For ${months} ${months === 1 ? 'month' : 'months'} at ${v('rate')}% a year`;
    pockets = payment === null ? [] : [
      { label: 'Total repayment', icon: 'payments', value: rupees(payment * months) },
      { label: 'Total interest', icon: 'percent', value: rupees(Math.max(0, payment * months - v('principal'))) },
    ];
  } else {
    const newer = salaryInHand(v('gross'), v('deductions'), v('payroll'), true);
    const old = salaryInHand(v('gross'), v('deductions'), v('payroll'), false);
    label = 'In hand a month · new regime';
    figure = newer ? rupees(newer.monthly) : null;
    line = newer && old ? `Old regime: ${rupees(old.monthly)} a month` : 'This estimate covers salaries up to ₹50 lakh a year';
    pockets = newer && old ? [
      { label: 'Tax a year · new', icon: 'receipt_long', value: rupees(newer.tax) },
      { label: 'Tax a year · old', icon: 'receipt_long', value: rupees(old.tax) },
    ] : [];
  }

  const field = (f: Field) => (
    <div key={f.key}>
      <label htmlFor={`calc-${calc}-${f.key}`} className="block text-[12px] font-semibold text-premium-charcoal mb-1.5">{f.label}</label>
      <div className="relative">
        {f.unit === '₹' && <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[15px] text-muted-taupe pointer-events-none" aria-hidden="true">₹</span>}
        <input
          id={`calc-${calc}-${f.key}`}
          inputMode={f.unit === 'months' ? 'numeric' : 'decimal'}
          autoComplete="off"
          value={typed[calc]?.[f.key] ?? ''}
          onChange={e => set(f.key, e.target.value)}
          placeholder="0"
          className={`w-full bg-zen-bg border border-black/[0.06] rounded-2xl py-3 text-[15px] tabular-nums text-premium-charcoal placeholder:text-muted-taupe/60 focus:outline-none focus:ring-2 focus:ring-sage/30 ${f.unit === '₹' ? 'pl-9 pr-4' : 'pl-4 pr-20'}`}
        />
        {f.unit && f.unit !== '₹' && (
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[13px] text-muted-taupe pointer-events-none" aria-hidden="true">{f.unit === '%' ? '% a year' : 'months'}</span>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative flex min-h-page w-full flex-col max-w-[430px] md:max-w-3xl lg:max-w-6xl mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg">
      <Garden />
      <PageHeader title="Calculate" onBack={() => onNavigate(AppScreen.DASHBOARD)} backLabel="Back to Home" />

      {/* Which calculator */}
      <div className="px-5 lg:px-8 pb-3">
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5 lg:mx-0 lg:px-0 lg:flex-wrap lg:overflow-visible" role="group" aria-label="Calculators">
          {CALCS.map(c => {
            const on = c.id === calc;
            return (
              <button
                key={c.id}
                onClick={() => { if (!on) { tick(); setCalc(c.id); } }}
                aria-pressed={on}
                className={`px-3.5 py-2 rounded-full text-[12px] font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${on ? 'bg-sage text-white shadow-sm' : 'bg-white border border-premium-charcoal/[0.08] text-muted-taupe hover:text-premium-charcoal'}`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">{c.icon}</span>
                {c.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-5 lg:px-8 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        {/* The answer, on the wallet */}
        <Denim className="lg:col-span-7" aria-label={`${CALCS.find(c => c.id === calc)?.name}: the answer`}>
          <div aria-live="polite" aria-atomic="true">
            <DenimLabel className="tracking-wide">{label}</DenimLabel>
            <DenimFigure className="mt-4">{figure ?? '—'}</DenimFigure>
            <p className="text-[12px] font-medium text-denim-mut mt-3 min-h-[18px]">{line}</p>
            {pockets.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5 mt-4">
                {pockets.map(p => <Pocket key={p.label} label={p.label} icon={p.icon} value={p.value} note={p.note} />)}
              </div>
            )}
          </div>
        </Denim>

        {/* The figures to type */}
        <Card className="lg:col-span-5 lg:row-span-2">
          <SectionTitle>Your figures</SectionTitle>
          {calc === 'subscriptions' ? (
            <div className="space-y-3">
              {subs.map((s, i) => (
                <fieldset key={s.id} className="rounded-2xl border border-premium-charcoal/[0.08] p-3 space-y-2.5">
                  <legend className="px-1 text-[12px] font-semibold text-premium-charcoal">Subscription {i + 1}</legend>
                  <input
                    aria-label={`Subscription ${i + 1}: name`}
                    value={s.name}
                    maxLength={60}
                    placeholder="Name, if you like"
                    onChange={e => setSubs(old => old.map(x => (x.id === s.id ? { ...x, name: e.target.value } : x)))}
                    className="w-full bg-zen-bg border border-black/[0.06] rounded-2xl px-4 py-2.5 text-[14px] text-premium-charcoal placeholder:text-muted-taupe/60 focus:outline-none focus:ring-2 focus:ring-sage/30"
                  />
                  <div className="flex gap-2">
                    <div className="relative flex-1 min-w-0">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[14px] text-muted-taupe pointer-events-none" aria-hidden="true">₹</span>
                      <input
                        aria-label={`Subscription ${i + 1}: amount each time`}
                        inputMode="decimal"
                        value={s.amount}
                        placeholder="0"
                        onChange={e => setSubs(old => old.map(x => (x.id === s.id ? { ...x, amount: clean(e.target.value) } : x)))}
                        className="w-full bg-zen-bg border border-black/[0.06] rounded-2xl pl-9 pr-3 py-2.5 text-[14px] tabular-nums text-premium-charcoal placeholder:text-muted-taupe/60 focus:outline-none focus:ring-2 focus:ring-sage/30"
                      />
                    </div>
                    <div className="flex shrink-0 rounded-full bg-premium-charcoal/[0.06] shadow-pressed p-1" role="group" aria-label={`Subscription ${i + 1}: how often`}>
                      {(['Monthly', 'Yearly'] as const).map(k => {
                        const on = (k === 'Yearly') === s.yearly;
                        return (
                          <button
                            key={k}
                            aria-pressed={on}
                            onClick={() => setSubs(old => old.map(x => (x.id === s.id ? { ...x, yearly: k === 'Yearly' } : x)))}
                            className={`px-3 rounded-full text-[12px] font-semibold ${on ? 'bg-white shadow-soft text-premium-charcoal' : 'text-muted-taupe'}`}
                          >
                            {k}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      onClick={() => setSubs(old => old.filter(x => x.id !== s.id))}
                      className="w-10 shrink-0 rounded-full flex items-center justify-center text-muted-taupe hover:text-rose"
                      aria-label={`Remove subscription ${i + 1}`}
                    >
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
                    </button>
                  </div>
                </fieldset>
              ))}
              {subs.length === 0 && <p className="text-[13px] text-muted-taupe">No subscriptions yet. Add one to start.</p>}
              <button
                onClick={() => { tick(); setSubs(old => [...old, { id: nextSub, name: '', amount: '', yearly: false }]); setNextSub(n => n + 1); }}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-2xl bg-sage-light text-sage text-[13px] font-semibold"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add</span>
                Add a subscription
              </button>
            </div>
          ) : (
            <div className="space-y-4">{FIELDS[calc].map(field)}</div>
          )}
          <p className="text-[11px] text-muted-taupe leading-relaxed mt-4">
            What you type stays on this screen and isn't saved. Blank or negative amounts count as zero; months are whole months.
          </p>
        </Card>

        {/* How it's worked out */}
        <Card className="lg:col-span-7">
          <SectionTitle>How it's worked out</SectionTitle>
          <p className="text-[13px] text-muted-taupe leading-relaxed">{HOW[calc]}</p>
          {calc === 'salary' && (
            <ul className="mt-3 space-y-2 list-disc pl-5 text-[12px] text-muted-taupe leading-relaxed">
              {SALARY_RULES.map(r => <li key={r}>{r}</li>)}
            </ul>
          )}
          {calc === 'left' && (
            <button onClick={() => onNavigate(AppScreen.LEFT_TO_SPEND)} className="mt-3 text-[10px] text-sage font-semibold uppercase tracking-wider hover:underline">
              See yours, worked out from your entries
            </button>
          )}
          <p className="text-[11px] text-muted-taupe leading-relaxed mt-3">
            An estimate to plan with, not financial advice. Check important figures with your bank, lender or employer.
          </p>
        </Card>
      </div>
    </div>
  );
};

export default Calculators;
