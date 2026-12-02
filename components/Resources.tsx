import React, { useEffect, useState } from 'react';
import { AppScreen } from '../types';
import PageHeader from './ui/PageHeader';
import { Card, IconChip, SectionTitle } from './ui/Paper';
import Garden from './ui/Garden';
import { exportFile, type ExportOutcome } from '../utils/exportFile';
import { log } from '../utils/log';
import { openAt } from '../utils/screenSection';
import { IS_WEB, SELF_NAME } from '../utils/platform';
import {
  BUDGET_SHEET_FILE, FINANCE_TERMS, PAYMENT_TERMS, RESOURCES, RESOURCE_GROUPS,
  budgetSheetCsv, chooseResource, chosenResource, findTerms,
  type BankGuide, type Resource, type Term,
} from '../services/resources';

/**
 * Account → Resources (1.13.0): the website's guides and references in the
 * app (services/resources.ts). The list, and one page that shows whichever
 * was chosen: a bank's statement steps, the payment codes, money terms or
 * the budget sheet. The calculators are Home → Calculate.
 */

// Account's frame (components/Profile.tsx): settings' width; in the web app
// on desktops, lined up with the other tabs' left edge.
const FRAME = `relative flex min-h-page w-full flex-col max-w-[430px] md:max-w-2xl ${IS_WEB ? 'lg:max-w-6xl' : 'lg:max-w-3xl'} mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg`;
const SECTION = IS_WEB ? 'px-6 pt-2 space-y-4 lg:px-8 lg:max-w-3xl' : 'px-6 pt-2 space-y-4';

const TINT: Record<Resource['kind'], string> = {
  bank: 'bg-sage-light text-sage',
  codes: 'bg-ocean-light text-ocean',
  terms: 'bg-lavender-light text-lavender',
  sheet: 'bg-sand-light text-sand-ink',
};

const primary = 'inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-sage text-white text-[14px] font-semibold shadow-soft active:scale-[0.98] transition-transform disabled:opacity-60';
const secondary = 'inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-sage-light text-sage text-[14px] font-semibold active:scale-[0.98] transition-transform';

const Icon: React.FC<{ name: string; className?: string }> = ({ name, className = 'text-[20px]' }) => (
  <span className={`material-symbols-outlined ${className}`} aria-hidden="true">{name}</span>
);

/** Numbered steps, each number in a small sage circle. */
const Steps: React.FC<{ items: string[] }> = ({ items }) => (
  <ol className="space-y-3">
    {items.map((text, i) => (
      <li key={text} className="flex gap-3">
        <span className="w-6 h-6 rounded-full bg-sage-light text-sage text-[12px] font-bold flex items-center justify-center shrink-0 mt-px tabular-nums" aria-hidden="true">{i + 1}</span>
        <span className="text-[14px] text-premium-charcoal leading-relaxed">{text}</span>
      </li>
    ))}
  </ol>
);

const Resources: React.FC<{ onNavigate: (screen: AppScreen) => void; page?: 'list' | 'guide' }> = ({ onNavigate, page = 'list' }) =>
  page === 'guide' ? <Guide onNavigate={onNavigate} /> : <List onNavigate={onNavigate} />;

export default Resources;

/** Account → Resources: each guide in its group. */
const List: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const open = (r: Resource) => {
    chooseResource(r.slug);
    onNavigate(AppScreen.SELF_RESOURCE);
  };
  return (
    <div className={FRAME}>
      <Garden />
      <PageHeader title="Resources" onBack={() => onNavigate(AppScreen.SELF)} backLabel={`Back to ${SELF_NAME}`} />
      <div className={SECTION}>
        <p className="px-1 text-[13px] text-muted-taupe leading-relaxed">
          The guides from wall-ette.com, here whenever you need them: getting a statement from your bank, the codes on it, and the words around money.
        </p>
        {RESOURCE_GROUPS.map(group => (
          <section key={group} aria-labelledby={`res-${group}`}>
            <SectionTitle as="h3" className="px-1 mt-2"><span id={`res-${group}`}>{group}</span></SectionTitle>
            <ul className="bg-white rounded-3xl shadow-soft border border-black/[0.02] overflow-hidden divide-y divide-premium-charcoal/[0.06]">
              {RESOURCES.filter(r => r.group === group).map(r => (
                <li key={r.slug}>
                  <button
                    onClick={() => open(r)}
                    className="w-full flex items-center gap-3 px-4 py-3.5 text-left active:bg-zen-cream transition-colors"
                  >
                    <IconChip icon={r.icon} tint={TINT[r.kind]} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-semibold text-premium-charcoal">{r.title}</span>
                      <span className="block text-[12px] text-muted-taupe truncate">{r.line}</span>
                    </span>
                    <Icon name="chevron_right" className="text-muted-taupe/60 text-[20px]" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="px-1 text-[11px] text-muted-taupe leading-relaxed">
          Guides to help you find your way, not financial advice.
        </p>
      </div>
    </div>
  );
};

/** One resource, the one chosen on the list. */
const Guide: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const r = chosenResource();
  const back = () => onNavigate(AppScreen.SELF_RESOURCES);
  // Opened without a choice (it can't be, from the list): the list instead.
  useEffect(() => { if (!r) back(); });
  if (!r) return null;
  return (
    <div className={FRAME}>
      <Garden />
      <PageHeader
        title={r.kind === 'bank' ? `${r.title} statement` : r.title}
        subtitle={r.group}
        onBack={back}
        backLabel="Back to Resources"
      />
      <div className={SECTION}>
        {r.kind === 'bank' && r.bank && <BankSteps bank={r.bank} onNavigate={onNavigate} />}
        {r.kind === 'codes' && (
          <Terms
            terms={PAYMENT_TERMS}
            intro="Each bank words its statements its own way, and a code alone doesn't say who was paid or what for. Match the amount, date, account and reference too."
          />
        )}
        {r.kind === 'terms' && <Terms terms={FINANCE_TERMS} />}
        {r.kind === 'sheet' && <BudgetSheet onNavigate={onNavigate} />}
      </div>
    </div>
  );
};

/** Where a bank keeps its statements, then what to check and keep safe. */
const BankSteps: React.FC<{ bank: BankGuide; onNavigate: (screen: AppScreen) => void }> = ({ bank, onNavigate }) => (
  <>
    <Card>
      <SectionTitle as="h3">Download it from {bank.name}</SectionTitle>
      <Steps
        items={[
          ...bank.steps,
          "Check it's the right account and dates, with the opening and closing balance. A file from the bank works better than screenshots.",
          "If the file has a password, follow your bank's instructions for it, and don't guess. Wall-ette asks for it only to open the file on this device, and doesn't keep it.",
        ]}
      />
      <p className="mt-4 text-[12px] text-muted-taupe leading-relaxed">
        Banks change their menus, date limits and file types, so use the closest statement option you see.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button onClick={() => onNavigate(AppScreen.IMPORT)} className={primary}>
          <Icon name="upload_file" />
          Import a statement
        </button>
        <button onClick={() => window.open(bank.url, '_blank', 'noopener,noreferrer')} className={secondary}>
          {bank.name} website
          <Icon name="open_in_new" className="text-[18px]" />
        </button>
      </div>
    </Card>
    <Card>
      <SectionTitle as="h3">Keep it safe</SectionTitle>
      <p className="text-[13px] text-premium-charcoal leading-relaxed">
        A statement holds sensitive details. Never share your banking password, PIN or an OTP with anyone, download statements only on a phone or computer you trust, and delete copies you no longer need.
      </p>
      <p className="mt-3 text-[13px] text-muted-taupe leading-relaxed">
        Entries missing? Check the dates you chose and whether a payment is still pending. If the statement is wrong or won't download, contact your bank through its official app or website.
      </p>
    </Card>
  </>
);

/** A list of terms, and a field that narrows it. */
const Terms: React.FC<{ terms: Term[]; intro?: string }> = ({ terms, intro }) => {
  const [text, setText] = useState('');
  const found = findTerms(terms, text);
  return (
    <>
      {intro && <p className="px-1 text-[13px] text-muted-taupe leading-relaxed">{intro}</p>}
      <div className="relative">
        <Icon name="search" className="absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-muted-taupe pointer-events-none" />
        <input
          type="search"
          value={text}
          onChange={e => setText(e.target.value)}
          aria-label="Find a term"
          placeholder="Find a term"
          enterKeyHint="search"
          autoComplete="off"
          className="w-full bg-white border border-black/[0.06] rounded-2xl pl-11 pr-11 py-3 text-[15px] text-premium-charcoal placeholder:text-muted-taupe/70 shadow-soft focus:outline-none focus:ring-2 focus:ring-sage/30 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {/* The Vault's way to clear a search, not the browser's own (blue on Android) */}
        {text && (
          <button
            onClick={() => setText('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-full text-muted-taupe hover:text-rose transition-colors"
            aria-label="Clear the search"
          >
            <Icon name="close" className="text-[18px]" />
          </button>
        )}
      </div>
      <p role="status" className="px-1 text-[11px] text-muted-taupe">
        {found.length === terms.length ? `${terms.length} terms` : `${found.length} of ${terms.length} terms`}
      </p>
      {found.length > 0 ? (
        <Card flush>
          <dl className="divide-y divide-premium-charcoal/[0.06]">
            {found.map(([term, meaning]) => (
              <div key={term} className="px-5 py-4">
                <dt className="text-[14px] font-semibold text-premium-charcoal">{term}</dt>
                <dd className="mt-1 text-[13px] text-muted-taupe leading-relaxed">{meaning}</dd>
              </div>
            ))}
          </dl>
        </Card>
      ) : (
        <Card>
          <p className="text-[13px] text-muted-taupe">Nothing matches “{text.trim()}”. Try part of the word.</p>
        </Card>
      )}
    </>
  );
};

const SAVED: Record<ExportOutcome | 'failed', string> = {
  downloaded: 'Downloaded. Open it from your downloads.',
  shared: 'Share sheet opened: pick where to save it.',
  failed: "Couldn't save the sheet. Try again.",
};

/** The monthly budget sheet: save the CSV, and how to use it. */
const BudgetSheet: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<ExportOutcome | 'failed' | null>(null);
  const save = async () => {
    setBusy(true);
    try {
      setSaved(await exportFile(BUDGET_SHEET_FILE, 'text/csv;charset=utf-8;', budgetSheetCsv()));
    } catch (e) {
      log.warn('Budget sheet not saved:', e);
      setSaved('failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Card>
        <SectionTitle as="h3">Your month on one sheet</SectionTitle>
        <p className="text-[13px] text-muted-taupe leading-relaxed">
          A CSV with a row for each kind of income, spending and saving: what you plan, what actually happened, and notes. It opens in Excel, Google Sheets or any spreadsheet app. Template rows only, with no data of yours and no formulas.
        </p>
        <button onClick={() => { void save(); }} disabled={busy} className={`${primary} mt-4 w-full`}>
          <Icon name="download" />
          {busy ? 'Saving…' : 'Save the budget sheet'}
        </button>
        <p role="status" className={`mt-2 min-h-[18px] text-[12px] ${saved === 'failed' ? 'text-rose' : 'text-muted-taupe'}`}>
          {saved ? SAVED[saved] : ''}
        </p>
      </Card>
      <Card>
        <SectionTitle as="h3">Using it</SectionTitle>
        <Steps
          items={[
            'Save a new copy for each month.',
            'Fill in the income you expect and what you plan for each row.',
            'Add what actually happened, from your statements.',
            "Compare what came in with what went out and what you saved. Money moved between your own accounts isn't new income.",
          ]}
        />
        <p className="mt-4 text-[12px] text-muted-taupe leading-relaxed">
          A CSV keeps no formatting or formulas, so add totals in your spreadsheet if you want them.
        </p>
      </Card>
      <Card className="flex items-center gap-3">
        <IconChip icon="donut_large" tint="bg-sage-light text-sage" />
        <p className="flex-1 min-w-0 text-[13px] text-muted-taupe leading-snug">Or let Wall-ette keep your budgets, from your own entries.</p>
        <button
          onClick={() => { openAt('goals'); onNavigate(AppScreen.INCOME_INSIGHTS); }}
          className="shrink-0 text-[12px] text-sage font-semibold hover:underline"
        >
          Set budgets
        </button>
      </Card>
    </>
  );
};
