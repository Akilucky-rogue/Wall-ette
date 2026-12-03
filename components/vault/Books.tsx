import React, { useId, useMemo, useState } from 'react';
import { AppScreen } from '../../types';
import { useProfiles } from '../../context/ProfilesContext';
import { useWallet } from '../../context/WalletContext';
import { prettyMerchant } from '../../services/analyticsService';
import { CASH_KEY, entryAccount, legacyAccount } from '../../services/accounts';
import { bookEntries, bookYears, booksCsv, fyName, fyOfMonth, spanText, type BookLine, type YearBooks } from '../../services/books';
import { ledgerYearBooks } from '../../services/ledger/yearBooks';
import { ledgerTaxPack, yearMonths } from '../../services/ledger/taxYear';
import { insidePairs } from '../../services/cashflow';
import { limitNote, presumptive, presumptiveRows, rateText, schemeNote, type Presumptive } from '../../services/presumptive';
import { profileLine } from '../../services/profileTypes';
import { taxPackCsv, yearText } from '../../services/taxPack';
import { exportFile } from '../../utils/exportFile';
import { localDay } from '../../utils/dates';
import { tick } from '../../utils/haptics';
import { money } from '../hub/common';
import PageHeader from '../ui/PageHeader';
import { Card, SectionTitle } from '../ui/Paper';
import { TaxPackLines } from './TaxPackView';
import { InvoicesCard } from '../data/Invoices';

/**
 * Books (from 1.13.0; docs: "Plan Shared, profiles and money terms" §4): a
 * business's or an HUF's year, April to March, from its own entries
 * (services/books.ts). A business: profit and loss, cash flow, taxes paid,
 * presumptive income (services/presumptive.ts) and, if it keeps them,
 * invoices. An HUF: income and outgoings, cash flow and its tax pack.
 * BooksBody is the same books for the person a business's or an HUF's
 * wallet is shared with (components/shared/SharedView.tsx).
 */

const signed = (p: number): string => `${p < 0 ? '−' : ''}${money(p)}`;
const EXPENSES_SHOWN = 8;

const Row: React.FC<{ label: React.ReactNode; value: string; sub?: string; strong?: boolean; tone?: 'good' | 'bad' }> = ({ label, value, sub, strong, tone }) => (
  <div className="flex items-center justify-between gap-3 py-2 border-b border-black/[0.04] last:border-0">
    <span className="min-w-0">
      <span className={`block text-[14px] ${strong ? 'font-semibold' : ''} text-premium-charcoal`}>{label}</span>
      {sub && <span className="block text-[12px] text-muted-taupe">{sub}</span>}
    </span>
    <span className={`text-[14px] shrink-0 tabular-nums ${strong ? 'font-semibold' : ''} ${tone === 'good' ? 'text-sage' : tone === 'bad' ? 'text-rose' : 'text-premium-charcoal'}`}>{value}</span>
  </div>
);

const count = (l: BookLine): string => `${l.count} ${l.count === 1 ? 'entry' : 'entries'}`;

/** Lines in a group, the biggest first; past `max`, the rest open on a tap. */
const Lines: React.FC<{ lines: readonly BookLine[]; max?: number; empty: string }> = ({ lines, max = Infinity, empty }) => {
  const [all, setAll] = useState(false);
  if (!lines.length) return <p className="text-[13px] text-muted-taupe py-2">{empty}</p>;
  const shown = all ? lines : lines.slice(0, max);
  const rest = lines.slice(shown.length);
  return (
    <>
      {shown.map(l => <Row key={l.label} label={l.label} sub={count(l)} value={money(l.amount)} />)}
      {rest.length > 0 && (
        <button onClick={() => { tick(); setAll(true); }} className="w-full text-left py-2 text-[13px] font-semibold text-sage">
          {rest.length} more, {money(rest.reduce((s, l) => s + l.amount, 0))}
        </button>
      )}
    </>
  );
};

const ProfitAndLoss: React.FC<{ b: YearBooks; business: boolean }> = ({ b, business }) => {
  const income = business ? b.receipts : [...b.receipts, ...b.otherIncome].sort((x, y) => y.amount - x.amount);
  const result = b.profit;
  return (
    <Card className="space-y-1">
      <h2 className="font-display font-bold text-[17px] text-premium-charcoal">{business ? 'Profit and loss' : 'Income and outgoings'}</h2>
      <SectionTitle as="h3">{business ? 'Receipts' : 'Income'}</SectionTitle>
      <Lines lines={income} empty={business ? 'No receipts this year.' : 'No income this year.'} />
      <Row label={business ? 'Receipts' : 'Income'} value={money(business ? b.totals.receipts : b.totals.receipts + b.totals.otherIncome)} strong />
      {business && b.otherIncome.length > 0 && (
        <>
          <SectionTitle as="h3">Other income</SectionTitle>
          <Lines lines={b.otherIncome} empty="" />
        </>
      )}
      <SectionTitle as="h3">{business ? 'Expenses' : 'Outgoings'}</SectionTitle>
      <Lines lines={b.expenses} max={EXPENSES_SHOWN} empty={business ? 'No expenses this year.' : 'No outgoings this year.'} />
      {b.refunds !== 0 && <Row label="Less refunds" value={signed(-b.refunds)} />}
      <Row label={business ? 'Expenses' : 'Outgoings'} value={money(b.totals.expenses)} strong />
      <div className="pt-2">
        <Row
          label={business ? (result >= 0 ? 'Profit' : 'Loss') : 'Left over'}
          value={business ? money(Math.abs(result)) : signed(result)}
          strong
          tone={result >= 0 ? 'good' : 'bad'}
        />
      </div>
    </Card>
  );
};

const CashFlow: React.FC<{ b: YearBooks; business: boolean }> = ({ b, business }) => {
  const { investing: inv, financing: fin, other } = b.cash;
  const rows: [string, number, string?][] = [
    [business ? 'From the work' : 'Income less outgoings and tax', b.cash.operating, business ? 'Profit less taxes paid' : undefined],
  ];
  if (inv.bought || inv.sold) rows.push(['Investments', inv.sold - inv.bought, `Bought ${money(inv.bought)}, sold ${money(inv.sold)}`]);
  if (fin.capital) rows.push(['Capital introduced', fin.capital]);
  if (fin.drawings) rows.push(['Drawings', -fin.drawings]);
  if (fin.borrowed || fin.repaid) rows.push(['Loans', fin.borrowed - fin.repaid, `Borrowed ${money(fin.borrowed)}, repaid ${money(fin.repaid)}`]);
  if (other.in || other.out) rows.push(['Other money moved', other.in - other.out, `In ${money(other.in)}, out ${money(other.out)}`]);
  return (
    <Card className="space-y-1">
      <h2 className="font-display font-bold text-[17px] text-premium-charcoal">Cash flow</h2>
      <p className="text-[12px] text-muted-taupe">What changed the money in {business ? "the business's" : 'its'} accounts. Moves between its own accounts are left out.</p>
      {rows.map(([label, v, sub]) => <Row key={label} label={label} sub={sub} value={signed(v)} />)}
      <div className="pt-2"><Row label="Change in the accounts" value={signed(b.cash.net)} strong tone={b.cash.net >= 0 ? 'good' : 'bad'} /></div>
    </Card>
  );
};

const TaxesPaid: React.FC<{ b: YearBooks; business: boolean }> = ({ b, business }) => (
  <Card className="space-y-1">
    <h2 className="font-display font-bold text-[17px] text-premium-charcoal">Taxes paid</h2>
    <p className="text-[12px] text-muted-taupe">
      {business
        ? "Kept out of profit: GST paid is set against the GST collected, TDS paid is others' tax deposited, and income tax is on the profit."
        : 'Kept out of outgoings: tax paid is set against the tax due for the year.'}
    </p>
    <Lines lines={b.taxes} empty="" />
    <Row label="Taxes paid" value={money(b.totals.taxes)} strong />
  </Card>
);

/** Presumptive income: what a business would declare under the schemes that may fit it. */
export const PresumptiveCard: React.FC<{ p: Presumptive }> = ({ p }) => {
  const head = <h2 className="font-display font-bold text-[17px] text-premium-charcoal">Presumptive income</h2>;
  if (!p.options.length) {
    return (
      <Card className="space-y-1">
        {head}
        <p className="text-[13px] text-muted-taupe">An LLP can't use presumptive income: its income comes from its books of account.</p>
      </Card>
    );
  }
  const both = p.options.length > 1;
  const within = p.options.filter(o => o.within);
  const least = within.length ? Math.min(...within.map(o => o.deemed)) : null;
  return (
    <Card className="space-y-1">
      {head}
      <p className="text-[12px] text-muted-taupe">
        A small business may declare a set share of its receipts as income instead of the profit from its books{p.closed ? '' : '. This is the year so far'}.
      </p>
      <Row label="Receipts" value={money(p.receipts)} sub={p.gst ? 'With any GST collected: ask your CA whether to count it' : undefined} />
      <Row label="Of which in cash" value={money(p.cash)} sub={p.receipts > 0 ? `${p.cashPercent}% of receipts` : undefined} />
      {p.receipts <= 0 ? (
        <p className="text-[13px] text-muted-taupe py-2">No receipts in this year yet.</p>
      ) : p.options.map(o => (
        <div key={o.scheme} className="pt-3">
          <SectionTitle as="h3">
            {o.scheme === 'profession' ? (both ? 'If the work is a listed profession' : 'As a profession') : (both ? 'If it is a business' : 'As a business')}
          </SectionTitle>
          <Row label={o.section} sub={rateText(o.scheme)} value={money(o.deemed)} strong tone={o.within ? undefined : 'bad'} />
          <p className="text-[12px] text-muted-taupe pt-1">{limitNote(o, p.fy, p.closed)} {schemeNote(o.scheme, p.act)}</p>
        </div>
      ))}
      {p.receipts > 0 && (
        <p className="text-[12px] text-muted-taupe pt-3">
          The books show a {p.profit >= 0 ? 'profit' : 'loss'} of {money(Math.abs(p.profit))}.
          {least !== null && p.profit < least ? ' Declaring less than presumptive income needs books of account and an audit once total income is over the basic exemption limit.' : ' More than presumptive income may be declared.'}
        </p>
      )}
      <p className="text-[12px] text-muted-taupe">
        Receipts into Cash count as cash, and everything into a bank account as received by bank; a cheque that isn't account payee counts as cash. Not tax advice: a CA decides which scheme fits.
      </p>
    </Card>
  );
};

/**
 * A year's books: profit and loss (an HUF's income and outgoings) beside the
 * cash flow, taxes paid and, for a business, presumptive income; `after`
 * ends the second column (the owner's invoices).
 */
export const BooksBody: React.FC<{ b: YearBooks; business: boolean; pre?: Presumptive | null; after?: React.ReactNode }> = ({ b, business, pre, after }) => (
  <div className="grid gap-4 lg:grid-cols-2 items-start">
    <ProfitAndLoss b={b} business={business} />
    <div className="space-y-4">
      <CashFlow b={b} business={business} />
      {b.taxes.length > 0 && <TaxesPaid b={b} business={business} />}
      {business && pre && <PresumptiveCard p={pre} />}
      {after}
    </div>
  </div>
);

const Books: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const id = useId();
  const { activeProfile } = useProfiles();
  const { ledger, flowOf, cashMoves, ownPairs, reversedPairs, walletLoaded, accounts, book, ledgerSettings } = useWallet();
  const business = activeProfile?.type === 'business';
  const huf = activeProfile?.type === 'huf';
  const today = localDay();
  const pairs = useMemo(() => insidePairs(cashMoves, ownPairs, reversedPairs), [cashMoves, ownPairs, reversedPairs]);
  const legacy = useMemo(() => legacyAccount(accounts), [accounts]);
  const entries = useMemo(
    () => bookEntries({
      entries: ledger, flowOf, pairs, business,
      payee: t => prettyMerchant(t.merchant || '') || t.category || 'Entry',
      isCash: t => entryAccount(t, legacy) === CASH_KEY,
    }),
    [ledger, flowOf, pairs, business, legacy],
  );
  const years = useMemo(() => {
    const ys = bookYears(entries);
    const now = fyOfMonth(today.slice(0, 7));
    return ys.includes(now) ? ys : [now, ...ys];
  }, [entries, today]);
  const [fy, setFy] = useState<string | null>(null);
  const shownFy = fy && years.includes(fy) ? fy : years[0];
  // From 1.15.0 the year's figures come from the ledger (services/ledger/yearBooks.ts), so Books,
  // Vault's Cash flow and Net worth agree; the entries are the CSV's detail.
  const b = useMemo(() => ledgerYearBooks(book, shownFy, today), [book, shownFy, today]);
  const does = activeProfile?.does ?? 'other';
  const form = activeProfile?.form ?? 'proprietorship';
  const gst = !!activeProfile?.gstin;
  const pre = useMemo(() => (business ? presumptive(b, { does, form, gst }) : null), [business, b, does, form, gst]);
  // An HUF's tax pack: the same lines a CA gets in Shared, from the ledger (services/ledger/taxYear.ts).
  const pack = useMemo(() => {
    if (!huf) return null;
    const byId = new Map(ledger.map(t => [t.id, t]));
    const cleared = new Map(ledgerSettings.clearings.map(c => [c.id, c.entries[0]]));
    return ledgerTaxPack({
      postings: book.postings, chart: book.chart, fyStart: shownFy, months: yearMonths(shownFy, today), tds: ledgerSettings.tds,
      describe: id => {
        if (id.startsWith('tds:')) return { payee: 'TDS for the year' };
        const t = byId.get(cleared.get(id) ?? id.replace(/^(sched|cert)-/, ''));
        return t ? { payee: prettyMerchant(t.merchant || '') || t.category || 'Entry' } : null;
      },
    });
  }, [huf, ledger, ledgerSettings, book, shownFy, today]);
  const [note, setNote] = useState<string | null>(null);

  if (!activeProfile || (!business && !huf)) {
    return (
      <div className="pb-32">
        <PageHeader title="Books" onBack={() => onNavigate(AppScreen.DASHBOARD)} />
        <div className="px-5 lg:px-8"><Card><p className="text-[14px] text-muted-taupe">Books are kept for a business's or an HUF's wallet. Open one from Whose wallet on Home.</p></Card></div>
      </div>
    );
  }

  const stem = activeProfile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'books';
  const download = async (what: 'books' | 'tax') => {
    const { csv, rows } = what === 'books' ? booksCsv(b, entries, business ? 'business' : 'huf', pre ? presumptiveRows(pre) : []) : taxPackCsv(pack!);
    try {
      const how = await exportFile(`wall-ette-${stem}-${what === 'books' ? 'books' : 'tax-pack'}-${shownFy.slice(0, 4)}.csv`, 'text/csv;charset=utf-8;', csv);
      setNote(`${rows} rows ${how === 'downloaded' ? 'downloaded' : 'ready to save or send'}.`);
    } catch {
      setNote("Couldn't save the file. Try again.");
    }
  };

  return (
    <div className="pb-32">
      <PageHeader title="Books" subtitle={`${activeProfile.name} · ${profileLine(activeProfile)}`} onBack={() => onNavigate(AppScreen.DASHBOARD)} />
      <div className="px-5 lg:px-8 space-y-4 max-w-6xl">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className="text-[12px] font-semibold text-muted-taupe">Year</label>
          <select
            id={id}
            value={shownFy}
            onChange={e => { tick(); setFy(e.target.value); setNote(null); }}
            className="bg-white border border-black/[0.08] rounded-full px-3 py-1.5 text-[14px] font-semibold text-premium-charcoal shadow-soft"
          >
            {years.map(y => <option key={y} value={y}>{huf ? yearText(y) : fyName(y)}</option>)}
          </select>
          <span className="text-[12px] text-muted-taupe">{walletLoaded ? spanText(b) : 'Your entries are on their way…'}</span>
        </div>

        {business && activeProfile.gstin && (
          <p className="text-[12px] text-muted-taupe -mt-2">GSTIN {activeProfile.gstin}</p>
        )}

        <BooksBody
          b={b}
          business={business}
          pre={pre}
          after={business && activeProfile.invoices ? <InvoicesCard profile={activeProfile} fy={shownFy} /> : null}
        />

        {huf && pack && (
          <section aria-label="Tax pack" className="space-y-4">
            <Card className="space-y-2">
              <h2 className="font-display font-bold text-[17px] text-premium-charcoal">Tax pack · {pack.year}</h2>
              <p className="text-[13px] text-premium-charcoal">Possible items for the HUF's return, found from its categories and payees.</p>
              <p className="text-[12px] text-muted-taupe">
                Check each one. Not tax advice: the AIS, the certificates and a CA decide.
                {pack.act === '2025' ? " Section numbers are the Income-tax Act, 2025's, with the 1961 Act's in brackets." : ''}
              </p>
            </Card>
            <TaxPackLines key={pack.fy} pack={pack} />
          </section>
        )}

        <Card className="space-y-2">
          <SectionTitle>Download</SectionTitle>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => download('books')} className="px-3.5 py-2 rounded-full bg-white border border-sage-border text-[13px] font-semibold text-premium-charcoal">Books (CSV)</button>
            {huf && pack && <button onClick={() => download('tax')} className="px-3.5 py-2 rounded-full bg-white border border-sage-border text-[13px] font-semibold text-premium-charcoal">Tax pack (CSV)</button>}
          </div>
          {note && <p role="status" className="text-[12px] text-muted-taupe">{note}</p>}
          <p className="text-[12px] text-muted-taupe pt-1">
            From {activeProfile.name}'s entries and their categories, on a cash basis: money in and out in the year{business ? ', GST included where it was paid' : ''}. Not accounting or tax advice: check them with your CA.
          </p>
        </Card>
      </div>
    </div>
  );
};

export default Books;
