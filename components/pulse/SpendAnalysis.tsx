import React, { useMemo, useState } from 'react';
import { AppScreen, TransactionType } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { localDay, parseDay } from '../../utils/dates';
import { Mascot } from '../ui/Brand';
import { pulseView, usePulseView } from '../pulseView';
import { tick } from '../../utils/haptics';
import { openAt, type ScreenSection } from '../../utils/screenSection';
import { analyzePulse, familyMoney, keptShare, pulseWords, type FamilyMoney, type Insight, type PulseResult, type PulseWords } from '../../services/pulseAnalysis';
import { PulseWordsContext, usePulseWords } from '../charts/pulseWords';
import { useProfiles } from '../../context/ProfilesContext';
import { detectRecurringCharges, priceRises, prettyMerchant } from '../../services/analyticsService';
import UnsortedTransfers from '../vault/UnsortedTransfers';
import PageHeader from '../ui/PageHeader';
import { useBudgetLines } from '../vault/useReports';
import { Denim, DenimFigure, DenimLabel, Pocket } from '../ui/Denim';
import { Card, IconChip, SectionTitle } from '../ui/Paper';
import MoneyInOut from '../charts/MoneyInOut';
import PaceChart from '../charts/PaceChart';
import { CalendarHeat, RankedBars, SplitBar, UsualBars, WeekdayBars } from '../charts/SpendCharts';
import PlanLock from '../account/PlanLock';
import { useLimits, usePlan } from '../../services/plan';
import { opens, type Feature } from '../../services/planRules';
import { openPlans } from '../../services/planSheet';
import Garden from '../ui/Garden';
import { TopBarRow } from '../home/HomeBar';
import { useAccountPlaces } from '../home/AccountSheets';
import { AccountCard, AccountStack, accountTints } from '../home/AccountCards';
import { CASH_KEY, entryAccount, legacyAccount } from '../../services/accounts';
import { showAccountInVault } from '../../utils/vaultAccount';

/** Pulse is a hub (the month at a glance) with a page for each topic. */
export type PulsePage = 'hub' | 'trends' | 'categories' | 'recurring' | 'health';

interface SpendAnalysisProps {
  onNavigate: (screen: AppScreen) => void;
  page?: PulsePage;
}

const PAGE_TITLE: Record<PulsePage, string> = {
  hub: 'Pulse', trends: 'Trends', categories: 'Categories', recurring: 'Recurring', health: 'Overview',
};

const TONE: Record<Insight['tone'], { tint: string; group: string }> = {
  watch: { tint: 'bg-rose-light text-rose', group: 'Worth a look' },
  good: { tint: 'bg-sage-light text-sage', group: 'Going well' },
  info: { tint: 'bg-ocean-light text-ocean', group: 'Good to know' },
};

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const shortDay = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/**
 * Pulse's own quick services, as Home has them: the pages that go deeper (the
 * web app after 1.9.0, both apps from 1.10.0). From 1.13.0 Category split is
 * part of Categories, Money moved lives in Vault, and Insights is Overview.
 * From 1.15.0 Story (the month told) is here; it was one of Vault's views.
 */
const DIVE_DEEP: readonly { screen: AppScreen; title: string; icon: string; tint: string; feature?: Feature }[] = [
  { screen: AppScreen.PULSE_HEALTH, title: 'Overview', icon: 'summarize', tint: 'bg-sand-light text-sand-ink' },
  { screen: AppScreen.PULSE_CATEGORIES, title: 'Categories', icon: 'donut_large', tint: 'bg-sage-light text-sage' },
  { screen: AppScreen.PULSE_TRENDS, title: 'Trends', icon: 'show_chart', tint: 'bg-ocean-light text-ocean', feature: 'trends' },
  // Free sees how many recurring charges there are; the list is Essential's.
  { screen: AppScreen.PULSE_RECURRING, title: 'Recurring', icon: 'autorenew', tint: 'bg-lavender-light text-lavender', feature: 'recurring' },
  // Story's Flow is Essential's and the story itself Plus's.
  { screen: AppScreen.INCOME_INSIGHTS, title: 'Story', icon: 'auto_stories', tint: 'bg-rose-light text-rose', feature: 'flow' },
];

const SpendAnalysis: React.FC<SpendAnalysisProps> = ({ onNavigate, page = 'hub' }) => {
  // Pulse analyses real spending and income only: money moved to your own
  // accounts, family or investments is left out (audit H3).
  const { counted: all, transactions, flowOf, formatWhole, formatAmountCompact, dailyLimit, accounts } = useWallet();
  // Free looks at the last 3 months and Essential at 12; older entries stay
  // saved, in Vault (services/planRules.ts). Plus, and plans switched off, see every month.
  const limits = useLimits(accounts);
  const from = limits.from;
  const floorKey = from ? from.slice(0, 7) : '';
  const counted = useMemo(
    () => (from ? all.filter(t => t.date.slice(0, 10) >= from) : all),
    [all, from],
  );
  const olderHidden = counted.length < all.length;
  const view = usePulseView();
  // A business's wallet speaks of receipts, expenses and profit (from 1.13.0).
  const { activeProfile } = useProfiles();
  const w = pulseWords(activeProfile?.type === 'business');
  const [heatDay, setHeatDay] = useState<number | null>(null);
  const now = new Date();

  // The months the data covers; until one is picked, Pulse shows the newest
  // data's month (never a month after this one).
  const { firstKey, newestKey } = useMemo(() => {
    let first = '', newest = '';
    for (const t of counted) {
      const d = t.date.slice(0, 10);
      if (!first || d < first) first = d;
      if (d > newest) newest = d;
    }
    return { firstKey: first.slice(0, 7), newestKey: newest.slice(0, 7) };
  }, [counted]);
  const nowKey = monthKey(now);
  const picked = view.month
    ?? (newestKey && newestKey < nowKey ? parseDay(`${newestKey}-01`) : new Date(now.getFullYear(), now.getMonth(), 1));
  // A month picked on a plan with more months, before this plan's, opens at their start.
  const selected = floorKey && monthKey(picked) < floorKey ? parseDay(`${floorKey}-01`) : picked;
  const selKey = monthKey(selected);

  // The month's budget groups over their limit (Vault › Budget, 1.15.0).
  const budgetLines = useBudgetLines(selKey);
  const overBudget = useMemo(() => budgetLines.filter(l => !l.fixed && l.actual > l.limit), [budgetLines]);
  const r = useMemo(
    () => analyzePulse({ counted, month: selected, money: formatWhole, overBudget, words: w }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [counted, selKey, formatWhole, overBudget, w],
  );

  // Money moved to Family payees: out of spending, shown on its own (from 1.8.0).
  const family = useMemo(
    () => familyMoney(transactions, flowOf, selected),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [transactions, flowOf, selKey],
  );

  // A stack of cards, as on Home (the web app after 1.9.0, both apps from
  // 1.10.0): all your accounts, then each one with its own spending for the month.
  const { places } = useAccountPlaces();
  const stacked = page === 'hub' && places.length > 1;
  const legacy = useMemo(() => legacyAccount(accounts), [accounts]);
  const tints = useMemo(() => accountTints(places.map(pl => pl.key), CASH_KEY), [places]);
  const accountPulses = useMemo(() => {
    if (!stacked) return [];
    return places.map(pl => ({
      place: pl,
      // A budget is the whole wallet's, so an account's card has no budget insight.
      r: analyzePulse({ counted: counted.filter(t => entryAccount(t, legacy) === pl.key), month: selected, money: formatWhole, words: w }),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stacked, places, counted, legacy, selKey, formatWhole, w]);

  // Back from the first month the plan shows, with older ones saved: say why it stops.
  const atFloor = !!floorKey && olderHidden && selKey <= (firstKey || floorKey);
  const goMonth = (offset: number) => {
    if (offset < 0 && atFloor) { openPlans('history'); return; }
    tick();
    setHeatDay(null);
    pulseView.setMonth(new Date(selected.getFullYear(), selected.getMonth() + offset, 1));
  };
  const canBack = (!!firstKey && selKey > firstKey) || atFloor;
  const canForward = selKey < nowKey;

  const open = (screen: AppScreen, section?: ScreenSection) => { if (section) openAt(section); onNavigate(screen); };

  const monthSwitch = (
    <div className="flex items-center rounded-full bg-white shadow-soft border border-black/[0.03] px-1 py-1 shrink-0">
      <button onClick={() => goMonth(-1)} disabled={!canBack} className="w-8 h-8 rounded-full flex items-center justify-center text-muted-taupe hover:text-sage hover:bg-zen-cream disabled:opacity-30" aria-label="Previous month">
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">chevron_left</span>
      </button>
      <button onClick={() => { setHeatDay(null); pulseView.setMonth(null); }} className="px-1.5 text-[12px] font-semibold text-premium-charcoal tabular-nums" title="Go to the newest month">
        {selected.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}
      </button>
      <button onClick={() => goMonth(1)} disabled={!canForward} className="w-8 h-8 rounded-full flex items-center justify-center text-muted-taupe hover:text-sage hover:bg-zen-cream disabled:opacity-30" aria-label="Next month">
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">chevron_right</span>
      </button>
    </div>
  );

  const shell = (body: React.ReactNode) => (
    <PulseWordsContext.Provider value={w}>
    <div className="relative flex h-auto min-h-page w-full flex-col max-w-[430px] lg:max-w-6xl mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg">
      <Garden />
      {page === 'hub' ? (
        // The top bar, as on Home and Vault, on phones too (3 Dec 2026
        // review): Ask Wall-ette, the bell and Account. No Personal | Family |
        // Shared: Pulse looks at your own money only (the owner, 6 Dec). The
        // month is picked on the cards, as Home's is.
        <div className="bg-zen-bg/80 backdrop-blur-md px-5 pt-5 md:pt-6 pb-2 lg:px-8 page-head sticky top-0 z-30">
          <TopBarRow
            onNavigate={onNavigate}
            lead={<h2 className="text-premium-charcoal text-[22px] lg:text-[26px] font-display font-bold tracking-tight leading-tight">Pulse</h2>}
          />
        </div>
      ) : (
      <PageHeader
        title={PAGE_TITLE[page]}
        onBack={() => onNavigate(AppScreen.ANALYSIS)}
        backLabel="Back to Pulse"
        right={page === 'recurring' ? undefined : monthSwitch}
      />
      )}
      {body}
    </div>
    </PulseWordsContext.Provider>
  );

  if (page === 'trends') return shell(<Trends r={r} onNavigate={onNavigate} heatDay={heatDay} setHeatDay={setHeatDay} />);
  if (page === 'categories') return shell(<Categories r={r} onNavigate={onNavigate} />);
  if (page === 'recurring') return shell(<Recurring />);
  if (page === 'health') return shell(<Insights r={r} open={open} words={w} />);

  // ── The hub ─────────────────────────────────────────────────────────────
  const empty = r.spent === 0 && r.cameIn === 0;
  const p = r.pace;
  const top = r.insights.filter(i => !(i.id === 'pace' && p.projected !== null)).slice(0, 3);
  const todaySpent = r.isCurrent && p.today ? r.daily[p.today - 1] ?? 0 : 0;
  const compareLine = r.compare
    ? r.compare.kind === 'sameDay'
      ? `${Math.abs(r.compare.change)}% ${r.compare.change >= 0 ? 'more' : 'less'} than by this day in ${r.prevName}`
      : `${Math.abs(r.compare.change)}% ${r.compare.change >= 0 ? 'more' : 'less'} than ${r.prevName}`
    : null;
  // The month is picked on the cards, as Home's is: one month for every card
  // in the stack (the web app after 1.9.0, both apps from 1.10.0).
  const cardMonthSwitch = (
    <div className="flex items-center text-[12px] font-semibold whitespace-nowrap shrink-0 -mr-1.5">
      <button onClick={() => goMonth(-1)} disabled={!canBack} className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/10 disabled:opacity-30" aria-label="Previous month">
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">chevron_left</span>
      </button>
      <button onClick={() => { setHeatDay(null); pulseView.setMonth(null); }} className="px-1 tabular-nums" title="Go to the newest month">
        {selected.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}
      </button>
      <button onClick={() => goMonth(1)} disabled={!canForward} className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-black/10 disabled:opacity-30" aria-label="Next month">
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">chevron_right</span>
      </button>
    </div>
  );
  /** Against the month before, or how far into the month: under each card's figure. */
  const compareOf = (x: PulseResult): string => x.compare
    ? x.compare.kind === 'sameDay'
      ? `${Math.abs(x.compare.change)}% ${x.compare.change >= 0 ? 'more' : 'less'} than by this day in ${x.prevName}`
      : `${Math.abs(x.compare.change)}% ${x.compare.change >= 0 ? 'more' : 'less'} than ${x.prevName}`
    : x.isCurrent ? `Day ${x.pace.through} of ${x.pace.daysInMonth}` : `${x.pace.daysInMonth} days`;
  const heroLine = empty ? `No entries for ${r.name}`
    : r.review ? (r.review.amount >= 1000 ? `${formatWhole(r.review.amount)} of this is still to review` : `${r.prevName} has ${formatWhole(r.review.prevAmount)} still to review`)
    : compareLine ?? (r.isCurrent ? `Day ${p.through} of ${p.daysInMonth}` : `${p.daysInMonth} days`);

  // The month's key figure, on the wallet.
  const heroBody = (
    <>
        <div className="flex items-center justify-between gap-3">
          <DenimLabel className="tracking-wide">{r.isCurrent ? `${w.Spent} in ${r.name} so far` : `${w.Spent} in ${r.name}`}</DenimLabel>
          {p.behind && p.through > 0 && <DenimLabel className="text-[11px]">Entries up to {p.through} {shortDay(selected).split(' ')[1]}</DenimLabel>}
        </div>
        <DenimFigure className="mt-4">{formatWhole(r.spent)}</DenimFigure>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 min-h-[28px]">
          <p className="text-[12px] font-medium text-denim-mut min-w-0">{heroLine}</p>
          {cardMonthSwitch}
        </div>
        <div className="grid grid-cols-2 gap-2.5 mt-3">
          <Pocket
            label={w.Income} icon="south_west"
            value={`+${formatAmountCompact(r.cameIn)}`}
            note={keptNote(r, w, formatAmountCompact)}
          />
          {r.isCurrent ? (
            p.projected !== null ? (
              <Pocket label="On course for" icon="speed" value={formatAmountCompact(p.projected)} note={`by ${p.daysInMonth} ${shortDay(selected).split(' ')[1]}`} />
            ) : (
              <Pocket label="Today" icon="today" value={`−${formatAmountCompact(todaySpent)}`} note={dailyLimit > 0 ? `Daily limit ${formatAmountCompact(dailyLimit)}` : shortDay(now)} />
            )
          ) : (
            <Pocket label="A day" icon="calendar_month" value={formatAmountCompact(r.spent / p.daysInMonth)} note={`over ${p.daysInMonth} days`} />
          )}
        </div>
    </>
  );
  // Each account's card in the stack: its spending for the month, its income, and how it's going.
  const accountSlides = accountPulses.map(({ place: pl, r: ar }) => {
    const ap = ar.pace;
    const aToday = ar.isCurrent && ap.today ? ar.daily[ap.today - 1] ?? 0 : 0;
    return {
      key: pl.key,
      label: pl.label,
      node: (
        <AccountCard
          label={pl.short}
          plain={pl.plain}
          cash={pl.key === CASH_KEY}
          tint={tints[pl.key]}
          balance={formatWhole(ar.spent)}
          note={ar.isCurrent ? `${w.Spent} in ${ar.name} so far` : `${w.Spent} in ${ar.name}`}
          onEntries={() => { showAccountInVault(pl.key); onNavigate(AppScreen.HISTORY); }}
        >
          <div className="relative mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 min-h-[28px]">
            <p className="text-[12px] font-medium min-w-0" style={{ color: 'var(--wallet-mut)' }}>
              {ar.spent === 0 && ar.cameIn === 0 ? `No entries for ${ar.name}` : compareOf(ar)}
            </p>
            {cardMonthSwitch}
          </div>
          <div className="relative grid grid-cols-2 gap-2.5 mt-3">
            <Pocket
              label={w.Income} icon="south_west"
              value={`+${formatAmountCompact(ar.cameIn)}`}
              note={keptNote(ar, w, formatAmountCompact)}
            />
            {ar.isCurrent ? (
              ap.projected !== null ? (
                <Pocket label="On course for" icon="speed" value={formatAmountCompact(ap.projected)} note={`by ${ap.daysInMonth} ${shortDay(selected).split(' ')[1]}`} />
              ) : (
                <Pocket label="Today" icon="today" value={`−${formatAmountCompact(aToday)}`} note={shortDay(now)} />
              )
            ) : (
              <Pocket label="A day" icon="calendar_month" value={formatAmountCompact(ar.spent / ap.daysInMonth)} note={`over ${ap.daysInMonth} days`} />
            )}
          </div>
        </AccountCard>
      ),
    };
  });

  return shell(
    <div className="px-5 lg:px-8 pt-1 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
      {stacked ? (
        <AccountStack
          arrows
          label={`${w.Spending} by account`}
          className="-mx-5 lg:mx-0 lg:col-span-7 lg:order-1"
          slides={[
            { key: 'all', label: 'All accounts', node: <Denim className="w-full" aria-label={`${w.Spending} in ${r.name}`}>{heroBody}</Denim> },
            ...accountSlides,
          ]}
        />
      ) : (
      <Denim className="lg:col-span-7 lg:order-1" aria-label={`${w.Spending} in ${r.name}`}>
        {heroBody}
      </Denim>
      )}

      {/* Dive deep: beside the wallet on wide screens, as Home's quick
          services sit; on phones and tablets, further down (CSS order). */}
      <nav className="lg:col-span-5 lg:order-2 order-last lg:pt-0" aria-label="Dive deep">
          <h3 className="text-premium-charcoal text-[15px] font-display font-bold tracking-tight mb-5 mt-2 lg:mt-0">Dive deep</h3>
          <div className="grid grid-cols-2 gap-4">
            {DIVE_DEEP.map((t, i) => (
              <button
                key={t.screen}
                onClick={() => onNavigate(t.screen)}
                // An odd one out takes the row's width, its icon beside its name.
                className={`flex items-center gap-3 bg-white p-4 rounded-3xl border border-black/[0.02] shadow-soft active:scale-95 transition-transform ${
                  i === DIVE_DEEP.length - 1 && DIVE_DEEP.length % 2 === 1 ? 'col-span-2 flex-row justify-center' : 'flex-col'
                }`}
              >
                <div className={`${t.tint} p-3 rounded-2xl relative`}>
                  <span className="material-symbols-outlined" aria-hidden="true">{t.icon}</span>
                  {t.feature && !opens(limits.access, t.feature) && (
                    <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-white shadow-soft flex items-center justify-center" title="In a paid plan">
                      <span className="material-symbols-outlined text-[13px] text-muted-taupe" aria-hidden="true">lock</span>
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-semibold text-muted-taupe uppercase tracking-tighter text-center leading-tight">
                  {t.title}
                  {t.feature && !opens(limits.access, t.feature) && <span className="sr-only"> (in a paid plan)</span>}
                </span>
              </button>
            ))}
          </div>
        </nav>

      {/* Transfers to unsorted payees wait apart until sorted (1.15.0);
          on wide screens, a full-width line above everything */}
      <UnsortedTransfers onNavigate={onNavigate} className="lg:col-span-12 lg:order-first" />

      {/* What stands out: the top findings */}
      <Card className="lg:col-span-5 lg:order-4 lg:row-span-2">
        <SectionTitle action={r.insights.length > 0 ? { label: 'Overview', onClick: () => onNavigate(AppScreen.PULSE_HEALTH) } : undefined}>
          What stands out
        </SectionTitle>
        {empty ? (
          <div className="flex flex-col items-center text-center py-4">
            <Mascot pose="think" height={84} />
            <p className="text-[13px] text-muted-taupe mt-3 max-w-[260px] leading-relaxed">Add an entry or import a statement and this month's findings show up here.</p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => onNavigate(AppScreen.NEW_ENTRY)} className="px-4 py-2 rounded-full bg-sage text-white text-[12px] font-semibold shadow-soft">Add an entry</button>
              <button onClick={() => onNavigate(AppScreen.IMPORT)} className="px-4 py-2 rounded-full bg-white text-premium-charcoal text-[12px] font-semibold shadow-soft border border-premium-charcoal/[0.08]">Import</button>
            </div>
          </div>
        ) : top.length === 0 ? (
          <p className="text-[13px] text-muted-taupe">Nothing unusual in {r.name}.</p>
        ) : (
          <ul className="divide-y divide-premium-charcoal/[0.06] -my-1">
            {top.map(i => <InsightRow key={i.id} insight={i} open={open} />)}
          </ul>
        )}
      </Card>


      <MoneyInOut className="lg:col-span-7 lg:order-3" months={r.months} selectedKey={r.key} liveKey={nowKey} />
      <SplitBar className="lg:col-span-7 lg:order-5" split={r.split} spent={r.spent} />

      {(family.out > 0 || family.prevOut > 0) && (
        <FamilyCard
          className="lg:col-span-12 lg:order-6"
          family={family}
          name={r.name}
          prevName={r.prevName}
          isCurrent={r.isCurrent}
          money={formatWhole}
          onOpen={() => open(AppScreen.MONEY_MOVED, 'family')}
        />
      )}

      {olderHidden && <PlanLock reason="history" compact className="lg:col-span-12 lg:order-7" />}

    </div>,
  );
};

/** Under a card's receipts or income: what was kept (a business's profit), or how far over it went. */
function keptNote(x: PulseResult, w: PulseWords, compact: (n: number) => string): string {
  if (!(x.cameIn > 0)) return 'Nothing yet';
  if (x.kept >= 0) return `${w.Kept} ${compact(x.kept)}, ${keptShare(x.kept, x.cameIn)}`;
  return w.business ? `Loss ${compact(-x.kept)}` : `${compact(-x.kept)} over income`;
}

/**
 * Sent to family (from 1.8.0): money moved to Family payees in the month,
 * against the month before, and who it went to. It's out of spending, so it
 * gets its own card; tapping opens Money moved's Family list.
 */
const FamilyCard: React.FC<{
  family: FamilyMoney;
  name: string;
  prevName: string;
  isCurrent: boolean;
  money: (n: number) => string;
  onOpen: () => void;
  className?: string;
}> = ({ family, name, prevName, isCurrent, money, onOpen, className = '' }) => {
  const diff = Math.round(family.out - family.prevOut);
  const compare = family.prevOut === 0
    ? `Nothing in ${prevName}`
    : diff === 0 ? `The same as ${prevName}`
    : `${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${prevName}`;
  const shown = family.people.slice(0, 3);
  const rest = family.people.length - shown.length;
  const widest = shown[0]?.amount ?? 0;
  return (
    <Card className={className}>
      <SectionTitle action={{ label: 'Family payees', onClick: onOpen }}>Sent to family</SectionTitle>
      <div className="lg:grid lg:grid-cols-2 lg:gap-8">
        <div>
          <p className="text-[28px] font-display font-bold text-premium-charcoal tabular-nums leading-tight">{money(family.out)}</p>
          <p className="text-[13px] text-muted-taupe mt-1">
            {family.out === 0 ? `Nothing ${isCurrent ? 'yet ' : ''}in ${name}. ${prevName}: ${money(family.prevOut)}.` : `${compare}.`}
          </p>
          <p className="text-[12px] text-muted-taupe mt-2 leading-relaxed">
            Money moved, not spent: it stays out of your spending and budgets.
            {family.in > 0 && <> {money(family.in)} came from family, which isn't income either.</>}
          </p>
        </div>
        {shown.length > 0 && (
          <ul className="mt-4 lg:mt-0 space-y-2.5" aria-label={`Sent to family in ${name}`}>
            {shown.map(p => (
              <li key={p.name}>
                <div className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="font-semibold text-premium-charcoal truncate">{p.name}</span>
                  <span className="tabular-nums text-premium-charcoal shrink-0">{money(p.amount)}</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-premium-charcoal/[0.06] overflow-hidden" aria-hidden="true">
                  <div className="h-full rounded-full bg-lavender" style={{ width: `${widest > 0 ? Math.max(4, (p.amount / widest) * 100) : 0}%` }} />
                </div>
                <p className="text-[11px] text-muted-taupe mt-0.5">{p.count} {p.count === 1 ? 'payment' : 'payments'}</p>
              </li>
            ))}
            {rest > 0 && <li className="text-[12px] text-muted-taupe">and {rest} more</li>}
          </ul>
        )}
      </div>
    </Card>
  );
};

/** One finding: its icon in the tone's tint, the line, the detail, and where to look. */
const InsightRow: React.FC<{ insight: Insight; open: (screen: AppScreen, section?: ScreenSection) => void }> = ({ insight, open }) => (
  <li className="flex items-start gap-3 py-3">
    <IconChip icon={insight.icon} tint={TONE[insight.tone].tint} size="sm" />
    <div className="flex-1 min-w-0">
      <p className="text-[14px] font-semibold text-premium-charcoal leading-snug">{insight.title}</p>
      <p className="text-[12px] text-muted-taupe leading-relaxed mt-0.5">{insight.detail}</p>
      {insight.action && (
        <button
          onClick={() => open(insight.action!.screen, insight.action!.section)}
          className="mt-1.5 text-[10px] text-sage font-semibold uppercase tracking-wider hover:underline"
        >
          {insight.action.label}
        </button>
      )}
    </div>
  </li>
);

/**
 * Ask Wall-ette: questions about your money in plain words. Not built yet,
 * so it says so; nothing on this card is pretend.
 */
const AskSoon: React.FC<{ className?: string; full?: boolean }> = ({ className = '', full = false }) => (
  <div className={`rounded-3xl border border-dashed border-premium-charcoal/[0.14] px-5 py-4 ${className}`}>
    <div className="flex items-center gap-3">
      <IconChip icon="forum" tint="bg-lavender-light text-lavender" size="sm" />
      <div className="flex-1 min-w-0">
        <p className="text-[14px] font-semibold text-premium-charcoal">Ask Wall-ette</p>
        <p className="text-[12px] text-muted-taupe leading-snug">Questions about your money, answered in plain words.</p>
      </div>
      <span className="text-[10px] uppercase tracking-widest text-muted-taupe font-bold shrink-0">Coming soon</span>
    </div>
    {full && (
      <ul className="mt-3 space-y-1.5 pl-11 text-[12px] text-muted-taupe">
        <li>“How much did I spend on food in the last three months?”</li>
        <li>“Which subscriptions went up this year?”</li>
        <li>“Can I afford a trip in March?”</li>
      </ul>
    )}
  </div>
);

// ── Trends ────────────────────────────────────────────────────────────────

const Trends: React.FC<{
  r: PulseResult;
  onNavigate: (screen: AppScreen) => void;
  heatDay: number | null;
  setHeatDay: (d: number | null) => void;
}> = ({ r, onNavigate, heatDay, setHeatDay }) => {
  const { counted, formatWhole } = useWallet();
  const w = usePulseWords();
  const [y, m] = [+r.key.slice(0, 4), +r.key.slice(5) - 1];
  const through = r.pace.through;
  const entries = useMemo(
    () => counted.filter(t => t.type === TransactionType.EXPENSE && t.date.slice(0, 7) === r.key),
    [counted, r.key],
  );
  const spentThrough = through > 0 ? r.pace.now[through - 1] ?? 0 : 0;
  const entriesThrough = entries.filter(t => +t.date.slice(8, 10) <= through);
  const monthShort = parseDay(`${r.key}-01`).toLocaleDateString('en-GB', { month: 'short' });
  const tiles = [
    { label: 'Payments', value: entriesThrough.length.toLocaleString('en-IN') },
    { label: 'A day', value: through > 0 ? formatWhole(spentThrough / through) : '–', note: `over ${through} ${through === 1 ? 'day' : 'days'}` },
    { label: 'A payment', value: entriesThrough.length ? formatWhole(spentThrough / entriesThrough.length) : '–', note: 'on average' },
  ];
  const dayList = heatDay !== null
    ? entries.filter(t => +t.date.slice(8, 10) === heatDay).sort((a, b) => b.amount - a.amount)
    : [];
  return (
    <div className="px-5 lg:px-8 pt-1 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
      <div className="grid grid-cols-3 gap-2.5 lg:col-span-12">
        {tiles.map(t => (
          <Card key={t.label} className="!p-3.5 text-center">
            <p className="text-[10px] uppercase tracking-widest text-muted-taupe font-bold">{t.label}</p>
            <p className="font-semibold text-[20px] leading-tight text-premium-charcoal mt-1 truncate tabular-nums">{t.value}</p>
            {t.note && <p className="text-[11px] text-muted-taupe truncate">{t.note}</p>}
          </Card>
        ))}
      </div>
      <PaceChart className="lg:col-span-7" pace={r.pace} compare={r.compare} monthName={r.name} prevName={r.prevName} monthShort={monthShort} />
      <CalendarHeat className="lg:col-span-5" daily={r.daily} year={y} month={m} through={through} selected={heatDay} onSelect={setHeatDay}>
        {heatDay !== null && (
          <div className="mt-3 pt-3 border-t border-premium-charcoal/[0.08]">
            <p className="text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-2">
              {heatDay} {monthShort} · {formatWhole(r.daily[heatDay - 1] ?? 0)}
            </p>
            {dayList.length === 0 ? (
              <p className="text-[12px] text-muted-taupe">Nothing {w.spent} on this day.</p>
            ) : (
              <ul className="space-y-2">
                {dayList.slice(0, 6).map(t => (
                  <li key={t.id} className="flex items-center gap-2 min-w-0 text-[12px]">
                    <span className="text-premium-charcoal truncate flex-1" title={t.merchant || t.category}>{prettyMerchant(t.merchant || t.category)}</span>
                    <span className="text-muted-taupe shrink-0">{t.category}</span>
                    <span className="font-semibold text-premium-charcoal shrink-0 tabular-nums">−{formatWhole(t.amount)}</span>
                  </li>
                ))}
                {dayList.length > 6 && (
                  <li>
                    <button onClick={() => onNavigate(AppScreen.HISTORY)} className="text-[10px] text-sage font-semibold uppercase tracking-wider hover:underline">
                      {dayList.length - 6} more in Vault
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>
        )}
      </CalendarHeat>
      <WeekdayBars className="lg:col-span-7" weekdays={r.weekdays} />
    </div>
  );
};

// ── Categories ────────────────────────────────────────────────────────────

// The chart's colours, in order of size (Category split's, until 1.13.0).
const CAT_COLORS = ['var(--sage)', 'var(--rose)', 'var(--lavender)', 'var(--ocean)', 'var(--sand)', '#E8C1A0', '#AED5D5', '#C5B8D9'];
const sharePct = (share: number, amount: number) => (share === 0 && amount > 0 ? 'under 1%' : `${share}%`);

/**
 * Where the month's spending went (from 1.13.0, what Category split showed on
 * a screen of its own): a ring of the categories, and the list. Opening a
 * category, on the ring or the list, shows its top payees.
 */
const CategoryBreakdown: React.FC<{ r: PulseResult; className?: string }> = ({ r, className = '' }) => {
  const { formatWhole, formatAmountCompact } = useWallet();
  const w = usePulseWords();
  const [open, setOpen] = useState<string | null>(null);
  const cats = r.categories;
  const chosen = cats.find(c => c.name === open) ?? null;
  const R = 74, SW = 24, C = 2 * Math.PI * R;
  let acc = 0;
  const arcs = cats.map((c, i) => {
    const len = r.spent > 0 ? (c.amount / r.spent) * C : 0;
    const arc = { name: c.name, color: CAT_COLORS[i % CAT_COLORS.length], len, offset: acc };
    acc += len;
    return arc;
  });
  const toggle = (name: string) => { tick(); setOpen(o => (o === name ? null : name)); };
  return (
    <Card className={className}>
      <SectionTitle aside={cats.length > 0 ? `${cats.length} ${cats.length === 1 ? 'category' : 'categories'}` : undefined}>By category</SectionTitle>
      {cats.length === 0 ? (
        <p className="text-[13px] text-muted-taupe leading-relaxed">No {w.spending} in {r.name} yet.</p>
      ) : (
        <div className="grid gap-5 sm:grid-cols-[176px_1fr] sm:items-start">
          <div className="relative w-[176px] h-[176px] mx-auto" role="img" aria-label={`${w.Spending} in ${r.name} by category`}>
            <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90" aria-hidden="true">
              {arcs.map(a => (
                <circle
                  key={a.name}
                  cx="100" cy="100" r={R} fill="none"
                  stroke={a.color}
                  strokeWidth={open === a.name ? SW + 6 : SW}
                  strokeDasharray={`${Math.max(0.5, a.len - 1.5)} ${C - Math.max(0.5, a.len - 1.5)}`}
                  strokeDashoffset={-a.offset}
                  opacity={open && open !== a.name ? 0.25 : 1}
                  onClick={() => toggle(a.name)}
                  className="cursor-pointer transition-all duration-200"
                />
              ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-7 text-center">
              <span className="text-[9px] font-medium uppercase tracking-[0.15em] text-muted-taupe truncate max-w-full">{chosen ? chosen.name : w.Spent}</span>
              <span className="text-[20px] font-semibold tabular-nums text-premium-charcoal">{formatWhole(chosen ? chosen.amount : r.spent)}</span>
              <span className="text-[10px] font-semibold text-muted-taupe">{chosen ? sharePct(chosen.share, chosen.amount) : r.name}</span>
            </div>
          </div>
          <ul className="divide-y divide-premium-charcoal/[0.06] -my-1 min-w-0">
            {cats.map((c, i) => {
              const isOpen = open === c.name;
              const color = CAT_COLORS[i % CAT_COLORS.length];
              return (
                <li key={c.name}>
                  <button
                    onClick={() => toggle(c.name)}
                    aria-expanded={isOpen}
                    className="w-full flex items-center gap-3 py-2.5 text-left"
                  >
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] font-semibold text-premium-charcoal truncate">{c.name}</span>
                      <span className="block text-[11px] text-muted-taupe">{c.count} {c.count === 1 ? 'payment' : 'payments'} · {sharePct(c.share, c.amount)}</span>
                    </span>
                    <span className="text-[13px] font-semibold tabular-nums text-premium-charcoal shrink-0">{formatWhole(c.amount)}</span>
                    <span className={`material-symbols-outlined text-[18px] text-muted-taupe/60 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true">expand_more</span>
                  </button>
                  {isOpen && c.payees.length > 0 && (
                    <ul className="pb-3 pl-5 space-y-1.5" aria-label={`Top payees in ${c.name}`}>
                      {c.payees.map(p => (
                        <li key={p.name} className="flex items-center gap-2 min-w-0">
                          <span className="text-[12px] text-premium-charcoal truncate flex-1" title={p.name}>{p.name}</span>
                          <span className="text-[11px] text-muted-taupe shrink-0">{p.count}×</span>
                          <span className="text-[12px] font-semibold tabular-nums text-premium-charcoal shrink-0">{formatAmountCompact(p.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
};

const Categories: React.FC<{ r: PulseResult; onNavigate: (screen: AppScreen) => void }> = ({ r, onNavigate }) => {
  const w = usePulseWords();
  const names = [...r.baseline].reverse().map(k => parseDay(`${k}-01`).toLocaleDateString('en-GB', { month: 'short' }));
  const span = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]}–${names[names.length - 1]}`;
  const baselineNote = r.usual.length
    ? r.isCurrent
      ? `Up to day ${r.pace.through}, against the same days of ${span}${names.length > 1 ? ' on average' : ''}`
      : `Against ${span}${names.length > 1 ? ', a month on average' : ''}`
    : '';
  return (
    <div className="px-5 lg:px-8 pt-1 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
      {/* Transfers to payees nobody has sorted wait apart until they are (1.15.0) */}
      <UnsortedTransfers onNavigate={onNavigate} className="lg:col-span-12" />
      <SplitBar className="lg:col-span-5" split={r.split} spent={r.spent} />
      {r.usual.length > 0 ? (
        <UsualBars className="lg:col-span-7" rows={r.usual} basis={baselineNote} />
      ) : (
        <Card className="lg:col-span-7">
          <SectionTitle>Compared with your usual</SectionTitle>
          <p className="text-[13px] text-muted-taupe leading-relaxed">Once your entries cover a full month before {r.name}, each category is compared with its usual here.</p>
        </Card>
      )}
      <CategoryBreakdown className="lg:col-span-7" r={r} />
      <RankedBars
        className="lg:col-span-5"
        title="Top payees"
        head={['Payee', w.Spent]}
        rows={r.payees.map(p => ({ name: p.name, amount: p.amount, note: `${p.count} ${p.count === 1 ? 'payment' : 'payments'}` }))}
      />
    </div>
  );
};

// ── Recurring ─────────────────────────────────────────────────────────────

const ICONS: [RegExp, string][] = [
  [/rent|house|emi|loan/i, 'home'], [/food|dining|grocer|coffee/i, 'restaurant'], [/health|medical|pharma|doctor/i, 'medication'],
  [/transport|fuel|taxi|metro|train/i, 'commute'], [/shop|clothing|electronics/i, 'shopping_bag'], [/stream|music|movie|entertain|game/i, 'movie'],
  [/utilit|electric|water|gas|bill/i, 'receipt_long'], [/phone|internet/i, 'smartphone'], [/educat|course|book/i, 'school'],
  [/insurance/i, 'shield'], [/gym/i, 'fitness_center'], [/subscri/i, 'subscriptions'],
];
const iconFor = (category: string) => ICONS.find(([re]) => re.test(category))?.[1] ?? 'autorenew';

const Recurring: React.FC = () => {
  const { counted, formatWhole, formatAmountCompact } = useWallet();
  // Free sees how many there are and what they cost; the list, the dates and
  // price rises are Essential's (services/planRules.ts 'recurring').
  const listOpen = opens(usePlan().access, 'recurring');
  const recurring = useMemo(() => detectRecurringCharges(counted, new Date(), Infinity), [counted]);
  const rises = useMemo(() => (listOpen ? priceRises(counted) : []), [counted, listOpen]);
  const monthly = recurring.reduce((s, c) => s + c.monthlyCost, 0);
  const today = localDay();
  return (
    <div className="px-5 lg:px-8 pt-1 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
      {recurring.length === 0 && !listOpen ? (
        <div className="lg:col-span-7"><PlanLock reason="recurring" /></div>
      ) : recurring.length === 0 ? (
        <Card className="text-center lg:col-span-7">
          <span className="material-symbols-outlined icon-fill text-lavender text-[28px]" aria-hidden="true">autorenew</span>
          <p className="font-display text-[18px] font-bold text-premium-charcoal mt-2">No regular charges yet</p>
          <p className="text-[12px] text-muted-taupe mt-1 leading-relaxed">
            Bills and subscriptions show up here once a payee charges you about the same amount on a regular schedule.
          </p>
        </Card>
      ) : (
        <div className="space-y-4 lg:col-span-7">
          <Denim compact aria-label="Recurring charges">
            <div className="flex items-end justify-between gap-3">
              <div>
                <DenimLabel className="tracking-wide">Every month, about</DenimLabel>
                <DenimFigure size="md" className="mt-1.5">{formatWhole(monthly)}</DenimFigure>
              </div>
              <p className="text-[12px] text-denim-mut text-right">
                {recurring.length} {recurring.length === 1 ? 'charge' : 'charges'}<br />
                {formatAmountCompact(monthly * 12)} a year
              </p>
            </div>
          </Denim>
          {!listOpen ? <PlanLock reason="recurring" compact /> : (
          <Card flush>
            <ul className="divide-y divide-premium-charcoal/[0.06]">
              {[...recurring].sort((a, b) => a.nextExpected.getTime() - b.nextExpected.getTime()).map(c => {
                const due = localDay(c.nextExpected);
                const days = Math.round((parseDay(due).getTime() - parseDay(today).getTime()) / 86400000);
                const next = days < 0 ? `was due ${shortDay(c.nextExpected)}` : days === 0 ? 'due today' : days === 1 ? 'due tomorrow' : `next ${shortDay(c.nextExpected)}`;
                return (
                  <li key={`${c.name}:${c.cadence}`} className="flex items-center gap-3 px-4 py-3">
                    <IconChip icon={iconFor(c.category)} tint="bg-lavender-light text-lavender" size="sm" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-semibold text-premium-charcoal truncate" title={c.name}>{prettyMerchant(c.name)}</span>
                      <span className={`block text-[11px] truncate ${days >= 0 && days <= 3 ? 'text-premium-charcoal font-medium' : 'text-muted-taupe'}`}>
                        {c.cadence.charAt(0) + c.cadence.slice(1).toLowerCase()} · {next}
                      </span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className="block text-[14px] font-semibold text-premium-charcoal tabular-nums">{formatWhole(c.amount)}</span>
                      {c.cadence !== 'MONTHLY' && <span className="block text-[11px] text-muted-taupe tabular-nums">{formatAmountCompact(c.monthlyCost)} a month</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
          )}
        </div>
      )}
      {rises.length > 0 && (
        <Card className="lg:col-span-5">
          <SectionTitle>Gone up in price</SectionTitle>
          <p className="text-[12px] text-muted-taupe -mt-1.5 mb-3">Same payee, same rhythm, a higher amount than before.</p>
          <ul className="space-y-3">
            {rises.slice(0, 6).map(rise => (
              <li key={rise.key} className="flex items-center gap-3">
                <IconChip icon="trending_up" tint="bg-rose-light text-rose" size="sm" />
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] font-semibold text-premium-charcoal truncate" title={rise.name}>{prettyMerchant(rise.name)}</span>
                  <span className="block text-[11px] text-muted-taupe tabular-nums">{formatAmountCompact(rise.from)} → {formatAmountCompact(rise.to)} a month</span>
                </span>
                <span className="text-[12px] font-semibold text-premium-charcoal tabular-nums shrink-0">+{formatAmountCompact(rise.annualExtra)} a year</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
};

// ── Overview: everything that stands out (Insights until 1.13.0) ─────────────

const Insights: React.FC<{ r: PulseResult; open: (screen: AppScreen, section?: ScreenSection) => void; words: PulseWords }> = ({ r, open, words }) => {
  const groups = (['watch', 'good', 'info'] as const)
    .map(tone => ({ tone, items: r.insights.filter(i => i.tone === tone) }))
    .filter(g => g.items.length > 0);
  return (
    <div className="px-5 lg:px-8 pt-1 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
      <div className="space-y-4 lg:col-span-7">
        {groups.length === 0 ? (
          <Card className="flex flex-col items-center text-center py-8">
            <Mascot pose="think" height={84} />
            <p className="text-[13px] text-muted-taupe mt-3 max-w-[280px] leading-relaxed">Nothing stands out in {r.name} yet. Findings show up as your entries build up.</p>
          </Card>
        ) : groups.map(g => (
          <Card key={g.tone}>
            <SectionTitle>{TONE[g.tone].group}</SectionTitle>
            <ul className="divide-y divide-premium-charcoal/[0.06] -my-1">
              {g.items.map(i => <InsightRow key={i.id} insight={i} open={open} />)}
            </ul>
          </Card>
        ))}
        <p className="text-[11px] text-muted-taupe leading-relaxed px-1">
          {words.business
            ? "Processed on this device from the business's entries; moves between its own accounts, the owner's capital and drawings, and investments aren't counted as expenses."
            : "Processed on this device from your entries; money moved between your own accounts, to family or to investments isn't counted as spending."}
        </p>
      </div>
      <AskSoon className="lg:col-span-5" full />
    </div>
  );
};

export default SpendAnalysis;
