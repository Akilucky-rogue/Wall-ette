/**
 * In-app notifications: the bell on Home (components/home/NotificationCenter.tsx).
 *
 * Built on the phone from what the app already holds: transactions, budgets,
 * the daily limit and savings goal, the security log of unlock attempts, the
 * update state and, once paid plans are on, the plan's dates. Nothing new is
 * collected or sent anywhere.
 *
 * Each notification's id names what it is about (a budget and month, a
 * charge's day, a failed unlock's time), so the bell can tell new ones from
 * ones already seen, and a budget going over after nearing its limit is news
 * again. Seen and dismissed ids stay on this device under a key ending in
 * `_<uid>`, which sign-out removes with the rest of the user's data
 * (services/session.ts).
 *
 * No React or Firebase here, so scripts/check-notifications.mjs runs it in Node.
 */
import { AppScreen, Transaction, TransactionType } from '../types';
import { detectRecurringCharges, normalizeMerchant, prettyMerchant, priceRises } from './analyticsService';
import { walletCopies } from './statementImport';
import { addDays, isDay, localDay, parseDay } from '../utils/dates';
import { shortDay as longMonthDay, type Message } from './noticeRules';
import { CANCEL_IN, isGiven, PAYMENT_IN, PRICES, STORE_NAME, storeTitle, type Entitlement, type Store } from './planRules';
import type { ScreenSection } from '../utils/screenSection';
import { CASH_KEY, isWithdrawal, type AccountAnchors } from './accounts';
import { personal } from './thisComputer';

export type NotificationTone = 'alert' | 'warn' | 'good' | 'info';

export type NotificationAction =
  | { kind: 'screen'; screen: AppScreen; section?: ScreenSection }
  | { kind: 'restart' }
  /** Google Play's update (services/appUpdates.ts installUpdate). */
  | { kind: 'update' }
  | { kind: 'whatsNew' }
  /** What changes when paid plans start (services/notices.ts showPlansNotice). */
  | { kind: 'plansNotice' }
  /** A message from Wall·ette, again (services/notices.ts showMessage). */
  | { kind: 'message'; id: string };

export interface AppNotification {
  id: string;
  tone: NotificationTone;
  /** A Material Symbols name. */
  icon: string;
  title: string;
  body: string;
  /** When it happened, for a notification about one event. */
  at?: Date;
  action: NotificationAction;
  /** Order in the list: lower comes first. */
  rank: number;
}

/** One lock-screen attempt from the security log (components/app/SecurityLock.tsx). */
export interface UnlockEvent {
  at: Date;
  ok: boolean;
  method?: string;
}

export interface NotificationInput {
  now: Date;
  /** Every transaction: for how recent the data is, and entries in twice. */
  transactions: Transaction[];
  /** Spending and income only, money moved left out (WalletContext's `counted`). */
  counted: Transaction[];
  /**
   * This month's budget lines with a limit (Vault › Budget, from 1.15.0:
   * groups, Family Support on its own line), with what the ledger says was
   * spent against each, in the base currency.
   */
  budgetLines: readonly BudgetLine[];
  dailyLimit: number;
  savingsGoal: number;
  /** Recent lock-screen attempts, in any order. */
  unlocks: UnlockEvent[];
  /** A downloaded update is waiting for a restart. */
  updateReady: boolean;
  /**
   * The versionCode Google Play offers, not yet downloading or downloaded
   * (0 when there's none). Listed even after "No thanks" in Google's dialog.
   */
  updateAvailable?: number;
  /** The running version, with the first line of its release notes if it has any. */
  release: { versionCode: number; version: string; first: string | null };
  /** An amount in the base currency as the app shows it, without paise. */
  money: (amountInBase: number) => string;
  /**
   * Recurring charges are tracked (Plus, or plans not on yet): bills due and
   * price rises. Off on Essential or with no plan. Default on.
   */
  recurring?: boolean;
  /** The member's plan (services/plan.ts), only while paid plans are on. */
  plan?: PlanDates | null;
  /** The day paid plans start, while it's ahead (services/notices.ts). */
  plansStart?: string | null;
  /** Messages from Wall·ette for this member, until they're taken back (services/notices.ts). */
  messages?: readonly Message[];
  /** The wallet's accounts, for Cash's count reminder (from 1.8.0; for everyone who takes out cash from 1.15.0). */
  accounts?: AccountAnchors;
  /** Cash's side of withdrawals and deposits (WalletContext's `cashMoves`). */
  cashMoves?: Transaction[];
  /**
   * Shared (context/SharedContext.tsx): questions about your entries waiting
   * for an answer, by share; and answers to your questions on others' shares.
   */
  shared?: {
    asked: { shareId: string; who: string; questions: { id: string; payee: string; askedAt: string }[] }[];
    answered: { shareId: string; owner: string; questions: { id: string; payee: string; answeredAt: string }[] }[];
  };
  /**
   * Splitz (3 Dec 2026 review, services/hubAttention.ts): reminders friends
   * sent you that still stand, and UPI payments to you to confirm. Amounts in
   * paise (Splitz keeps rupees whatever the wallet's currency).
   */
  splitz?: { id: string; kind: 'reminder' | 'confirm'; who: string; group: string; amount: number; at: string; paidTo?: string | null }[];
  /**
   * Vault › Review (from 1.15.0, services/ledger/reviewQueue.ts): payees to
   * sort and the one-time questions, money still to sort (rupees), and how
   * many entries wait for evidence.
   */
  review?: { questions: number; payees: number; stillToSort: number; waiting: number };
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** A price rise is news while the charge is this recent. */
const RECENT_DAYS = 45;
/** How far ahead a recurring charge counts as due soon. */
const DUE_AHEAD_DAYS = 3;
/** The import reminder appears when the newest entry is this old. */
const STALE_DAYS = 30;
/** Failed unlocks older than this are left out. */
const SECURITY_DAYS = 14;
/** A wrong password followed this soon by an unlock was a typo, not news. */
const TYPO_GRACE_MS = 5 * 60 * 1000;
/**
 * The free month's reminder shows from day 25 of its 30 (6 days left, the
 * charge falling on day 31), as wall-ette.com/pricing says. Google Play says
 * it emails one too.
 */
const TRIAL_REMIND_DAYS = 6;
/** A yearly plan's shows a week before it renews: a year is long enough to forget. */
const RENEWAL_REMIND_DAYS = 7;
/** A plan that won't renew is news this close to its end. */
const ENDING_DAYS = 5;
/** A budget this full is nearly used up (Vault › Budget's alerts say the same, from 1.15.0). */
const NEAR_BUDGET = 0.9;

/** One budget line this month: a group's limit and what was spent against it. */
export interface BudgetLine {
  key: string;
  label: string;
  limit: number;
  actual: number;
  /** Paid once a month (rent, staff): shows Paid or Due, no alerts. */
  fixed?: boolean;
}
const MAX_SHOWN = 20;

const RANK = {
  message: -1, security: 0, plan: 5, overBudget: 10, overLimit: 11, splitz: 14, asked: 15, copies: 20, creep: 23,
  due: 30, nearBudget: 31, review: 35, stale: 40, cash: 41, answered: 45, goal: 50, update: 60, release: 61,
} as const;
/** An answer to your question is news for this long. */
const ANSWER_DAYS = 14;
const CASH_COUNT_DAYS = 30;

/** Who a narration pays, as the screens show it. */
const payee = (raw: string): string => prettyMerchant(raw);
const dayOf = (t: Transaction): string => (isDay(t.date) ? t.date : localDay(parseDay(t.date)));
const shortDay = (d: Date): string => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const monthName = (d: Date): string => d.toLocaleString('en-GB', { month: 'long' });
const clock = (d: Date): string => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);

/** "today at 23:14", "yesterday at 09:02", "on 12 Nov at 18:40". */
export function whenSaid(at: Date, now: Date): string {
  const days = Math.round((parseDay(localDay(now)).getTime() - parseDay(localDay(at)).getTime()) / DAY_MS);
  const day = days === 0 ? 'today' : days === 1 ? 'yesterday' : `on ${shortDay(at)}`;
  return `${day} at ${clock(at)}`;
}

/** Whole days from `from` to `to`, two 'YYYY-MM-DD' days. */
const daysBetween = (from: string, to: string): number =>
  Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / DAY_MS);

function securityNotes({ unlocks, now }: NotificationInput): AppNotification[] {
  const since = now.getTime() - SECURITY_DAYS * DAY_MS;
  const unlocked = unlocks.filter(u => u.ok).map(u => u.at.getTime());
  const failed = unlocks
    .filter(u => !u.ok && u.at.getTime() >= since)
    .filter(u => !unlocked.some(t => t > u.at.getTime() && t - u.at.getTime() <= TYPO_GRACE_MS))
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  if (failed.length === 0) return [];

  const n = failed.length;
  const last = failed[0].at;
  const codes = failed.filter(f => f.method === 'MFA').length;
  const what = codes === 0 ? plural(n, 'password') : codes === n ? plural(n, 'code') : 'passwords or codes';
  return [{
    id: `security:${last.getTime()}`,
    tone: 'alert',
    icon: 'gpp_maybe',
    title: n === 1 ? 'Failed unlock attempt' : `${n} failed unlock attempts`,
    body: n === 1
      ? `A wrong ${what} was entered on the lock screen ${whenSaid(last, now)}. If that wasn't you, tap to change your password.`
      : `Wrong ${what} were entered on the lock screen, most recently ${whenSaid(last, now)}. If that wasn't you, tap to change your password.`,
    at: last,
    action: { kind: 'screen', screen: AppScreen.SELF_ACCOUNT },
    rank: RANK.security,
  }];
}

function budgetNotes({ counted, budgetLines, dailyLimit, now, money }: NotificationInput): AppNotification[] {
  const today = localDay(now);
  const month = today.slice(0, 7);
  let spentToday = 0;
  for (const t of counted) {
    if (t.type !== TransactionType.EXPENSE) continue;
    if (dayOf(t) === today) spentToday += t.amount;
  }

  const notes: AppNotification[] = [];
  const name = monthName(now);
  const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate();
  const left = daysLeft === 0
    ? `on the last day of ${name}`
    : `with ${daysLeft} ${plural(daysLeft, 'day')} left in ${name}`;

  const rows = budgetLines
    .filter(r => !r.fixed && r.limit > 0 && r.actual >= r.limit * NEAR_BUDGET)
    .map(r => ({ key: r.key, label: r.label, budget: r.limit, used: r.actual }))
    .sort((a, b) => b.used / b.budget - a.used / a.budget);
  for (const { key, label, budget, used } of rows) {
    const over = used > budget;
    notes.push({
      id: `budget:${key}:${month}:${over ? 'over' : 'near'}`,
      tone: over ? 'alert' : 'warn',
      icon: over ? 'error' : 'data_usage',
      title: over ? `${label} is over budget` : `${label} budget ${Math.floor((used / budget) * 100)}% used`,
      body: over
        ? `${money(used)} spent in ${name} against a ${money(budget)} budget, ${money(used - budget)} over.`
        : `${money(used)} of ${money(budget)} spent, ${left}.`,
      action: { kind: 'screen', screen: AppScreen.GOALS },
      rank: over ? RANK.overBudget : RANK.nearBudget,
    });
  }

  if (dailyLimit > 0 && spentToday > dailyLimit) {
    notes.push({
      id: `limit:${today}`,
      tone: 'alert',
      icon: 'speed',
      title: "Over today's limit",
      body: `${money(spentToday)} spent today, ${money(spentToday - dailyLimit)} more than your ${money(dailyLimit)} daily limit.`,
      action: { kind: 'screen', screen: AppScreen.ANALYSIS },
      rank: RANK.overLimit,
    });
  }
  return notes;
}

function walletNotes({ transactions, counted, now, money, recurring = true }: NotificationInput): AppNotification[] {
  const notes: AppNotification[] = [];
  const from = addDays(localDay(now), -RECENT_DAYS);

  // Entries imported twice change the balance; Vault removes the copies.
  const { copies, groups } = walletCopies(transactions);
  if (copies.length > 0) {
    let net = 0;
    for (const t of copies) net += t.type === TransactionType.INCOME ? t.amount : -t.amount;
    // One extra copy each: "twice"; any group with more: "more than once".
    const times = copies.length === groups ? 'twice' : 'more than once';
    notes.push({
      id: `copies:${copies.length}:${Math.round(net)}`,
      tone: 'warn',
      icon: 'content_copy',
      title: groups === 1 ? `A transaction is in your wallet ${times}` : `${groups} transactions are in your wallet ${times}`,
      body: `Usually from importing an overlapping statement. ${Math.abs(net) >= 1 ? `They change your balance by ${money(Math.abs(net))}. ` : ''}Remove the extra copies in Vault.`,
      action: { kind: 'screen', screen: AppScreen.HISTORY },
      rank: RANK.copies,
    });
  }

  // A subscription or bill that went up, while it's still being charged.
  for (const rise of recurring ? priceRises(counted).slice(0, 2) : []) {
    if (rise.lastDay < from) continue;
    notes.push({
      id: `creep:${rise.key}:${Math.round(rise.to)}`,
      tone: 'warn',
      icon: 'trending_up',
      title: `${payee(rise.name)} costs more`,
      body: `Up from ${money(rise.from)} to ${money(rise.to)} a month, about ${money(rise.annualExtra)} more a year.`,
      action: { kind: 'screen', screen: AppScreen.PULSE_RECURRING },
      rank: RANK.creep,
    });
  }
  return notes;
}

const CADENCE: Record<string, string> = {
  WEEKLY: 'a week', BIWEEKLY: 'every two weeks', MONTHLY: 'a month', YEARLY: 'a year',
};

function dueNotes({ counted, now, money, recurring = true }: NotificationInput): AppNotification[] {
  if (!recurring) return [];
  const today = localDay(now);
  return detectRecurringCharges(counted, now, Infinity)
    .map(r => ({ r, day: localDay(r.nextExpected) }))
    .filter(({ day }) => day >= today && daysBetween(today, day) <= DUE_AHEAD_DAYS)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : b.r.amount - a.r.amount))
    .slice(0, 3)
    .map(({ r, day }) => {
      const inDays = daysBetween(today, day);
      const when = inDays === 0 ? 'today' : inDays === 1 ? 'tomorrow' : `on ${shortDay(parseDay(day))}`;
      return {
        id: `due:${normalizeMerchant(r.name) || r.category}:${day}`,
        tone: 'info' as const,
        icon: 'event_upcoming',
        title: `${payee(r.name)} is due ${when}`,
        body: `Usually about ${money(r.amount)} ${CADENCE[r.cadence] ?? ''}`.trim() + '.',
        action: { kind: 'screen' as const, screen: AppScreen.PULSE_RECURRING },
        rank: RANK.due,
      };
    });
}

function dataNotes({ transactions, counted, savingsGoal, now, money }: NotificationInput): AppNotification[] {
  if (transactions.length === 0) return [];
  const notes: AppNotification[] = [];
  const today = localDay(now);
  const newest = transactions.reduce((d, t) => { const day = dayOf(t); return day > d ? day : d; }, '');

  if (daysBetween(newest, today) >= STALE_DAYS) {
    notes.push({
      id: `stale:${today.slice(0, 7)}`,
      tone: 'info',
      icon: 'upload_file',
      title: 'Time to import a statement',
      body: `Your newest entry is from ${shortDay(parseDay(newest))}. Import your latest statement to keep Home, Vault and Pulse up to date.`,
      action: { kind: 'screen', screen: AppScreen.IMPORT },
      rank: RANK.stale,
    });
  }

  // Last month's savings, once the data reaches into this month (so the
  // month is complete).
  const thisMonth = today.slice(0, 7);
  if (savingsGoal > 0 && newest.slice(0, 7) >= thisMonth) {
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonth = localDay(prev).slice(0, 7);
    let saved = 0;
    let any = false;
    for (const t of counted) {
      if (dayOf(t).slice(0, 7) !== prevMonth) continue;
      any = true;
      saved += t.type === TransactionType.INCOME ? t.amount : -t.amount;
    }
    if (any) {
      const met = saved >= savingsGoal;
      const name = monthName(prev);
      notes.push({
        id: `goal:${prevMonth}`,
        tone: met ? 'good' : 'info',
        icon: met ? 'savings' : 'flag',
        title: met ? `You met your savings goal in ${name}` : `${name}'s savings: ${money(saved)}`,
        body: met
          ? `${money(saved)} saved against a goal of ${money(savingsGoal)}.`
          : `${money(savingsGoal - saved)} short of your ${money(savingsGoal)} goal.`,
        action: { kind: 'screen', screen: AppScreen.GOALS },
        rank: RANK.goal,
      });
    }
  }
  return notes;
}

function appNotes({ updateReady, updateAvailable = 0, release }: NotificationInput): AppNotification[] {
  const notes: AppNotification[] = [];
  if (updateReady) {
    notes.push({
      id: `update:${release.versionCode}`,
      tone: 'info',
      icon: 'system_update',
      title: 'Update ready',
      body: 'Restart Wall-ette to finish installing the new version.',
      action: { kind: 'restart' },
      rank: RANK.update,
    });
  } else if (updateAvailable > release.versionCode) {
    notes.push({
      id: `update-available:${updateAvailable}`,
      tone: 'info',
      icon: 'system_update',
      title: 'Update available',
      body: 'A newer Wall-ette is on Google Play. Tap to update.',
      action: { kind: 'update' },
      rank: RANK.update,
    });
  }
  if (release.first) {
    notes.push({
      id: `release:${release.versionCode}`,
      tone: 'good',
      icon: 'auto_awesome',
      title: `What's new in ${release.version}`,
      body: release.first,
      action: { kind: 'whatsNew' },
      rank: RANK.release,
    });
  }
  return notes;
}

const PLAN_NAME = { essential: 'Essential', plus: 'Plus' } as const;

/** What an entitlement says about its dates and its money. */
export type PlanDates = Pick<Entitlement, 'plan' | 'cycle' | 'trial' | 'expiresAt' | 'autoRenewing' | 'state'> & Partial<Pick<Entitlement, 'source' | 'pendingChange' | 'next' | 'billed'>>;

/** The store's next charge that's worth a reminder, in the bell and on the phone. */
export interface NextCharge {
  /** The bell's id for it; the phone's reminder has the same. */
  id: string;
  /** The free month's first charge, or a yearly plan's renewal. */
  first: boolean;
  store: Store;
  day: Date;
  /** Reminded of from this many days before. */
  ahead: number;
  title: string;
  /** "charges ₹69 for Essential monthly", after the store's name. */
  charges: string;
  /** "To pay nothing, cancel in Google Play before then." */
  stop: string;
}

/**
 * The free month's first charge, and a yearly plan's renewal: what the store
 * will charge, when, and how to stop it. Null for a monthly renewal, a plan
 * that won't renew or was given, and one whose payment is being retried. A
 * move waiting for that day (Plus to Essential) is charged as what it moves
 * to. Under a plan they were given, it's the one the store goes on billing.
 */
export function nextCharge(theirs: PlanDates | null | undefined): NextCharge | null {
  const plan: PlanDates | null | undefined = theirs?.billed && isGiven({ source: theirs.source ?? null }) ? theirs.billed : theirs;
  if (!plan?.plan || !plan.expiresAt || !plan.autoRenewing || plan.state !== 'active') return null;
  if (plan.source && plan.source !== 'play' && plan.source !== 'apple') return null;
  if (!plan.trial && plan.cycle !== 'yearly') return null;
  const day = new Date(plan.expiresAt);
  if (!Number.isFinite(day.getTime())) return null;
  const store: Store = plan.source === 'apple' ? 'apple' : 'play';
  const next = plan.pendingChange ?? { plan: plan.plan, cycle: plan.cycle };
  const name = PLAN_NAME[next.plan];
  return {
    id: `${plan.trial ? 'trial-end' : 'plan-renews'}:${plan.expiresAt.slice(0, 10)}`,
    first: plan.trial,
    store,
    day,
    ahead: plan.trial ? TRIAL_REMIND_DAYS : RENEWAL_REMIND_DAYS,
    title: plan.trial ? `Your free month ends on ${shortDay(day)}`
      : plan.pendingChange ? `Your plan moves to ${name} on ${shortDay(day)}`
      : `${name} renews on ${shortDay(day)}`,
    charges: next.cycle ? `charges ₹${PRICES[next.plan][next.cycle].toLocaleString('en-IN')} for ${name} ${next.cycle}` : `charges for ${name}`,
    stop: `To ${plan.trial ? 'pay nothing' : 'stop it'}, cancel ${CANCEL_IN[store]} then.`,
  };
}

const messageNotes = ({ messages = [] }: NotificationInput): AppNotification[] => messages.map(m => ({
  id: `message:${m.id}`,
  tone: 'alert',
  icon: 'mail',
  title: m.title,
  body: 'A message from Wall·ette. Tap to read it.',
  at: new Date(m.at),
  action: { kind: 'message', id: m.id },
  rank: RANK.message,
}));

/**
 * The plan's dates: the day paid plans start, while it's ahead; then the
 * free month ending, a payment the store couldn't take, a plan that won't
 * renew, each opening Self → Membership.
 */
function planNotes({ plan, plansStart, now }: NotificationInput): AppNotification[] {
  if (plansStart) {
    return [{
      id: `plans-start:${plansStart}`,
      tone: 'info',
      icon: 'event_upcoming',
      title: `Paid plans start on ${longMonthDay(plansStart)}`,
      body: 'What stays free, what changes, and what the plans cost.',
      action: { kind: 'plansNotice' },
      rank: RANK.plan,
    }];
  }
  if (!plan?.plan || !plan.expiresAt) return [];
  const end = new Date(plan.expiresAt);
  if (!Number.isFinite(end.getTime())) return [];
  const name = PLAN_NAME[plan.plan];
  const store: Store = plan.source === 'apple' ? 'apple' : 'play';
  const day = shortDay(end);
  const key = plan.expiresAt.slice(0, 10);
  const action: NotificationAction = { kind: 'screen', screen: AppScreen.SELF_PLAN };
  if (plan.state === 'grace' || plan.state === 'on-hold') {
    return [{
      id: `plan-payment:${key}`,
      tone: 'alert',
      icon: 'credit_card_off',
      title: `${storeTitle(store)} couldn't take your payment`,
      body: `Update your payment method ${PAYMENT_IN[store]} to keep ${name}. Your records stay either way.`,
      action,
      rank: RANK.plan,
    }];
  }
  const left = (end.getTime() - now.getTime()) / DAY_MS;
  if (left <= 0) return [];
  const charge = nextCharge(plan);
  const toCharge = charge ? (charge.day.getTime() - now.getTime()) / DAY_MS : 0;
  if (charge && toCharge > 0 && toCharge <= charge.ahead) {
    return [{
      id: charge.id,
      tone: charge.first ? 'warn' : 'info',
      icon: charge.first ? 'event' : 'event_repeat',
      title: charge.title,
      body: `${storeTitle(charge.store)} then ${charge.charges}. ${charge.stop}`,
      action,
      rank: RANK.plan,
    }];
  }
  if (!plan.autoRenewing && left <= ENDING_DAYS) {
    // Joined before paid plans started: three months of Plus at ₹0 (functions/src/grants.ts earlyGrant).
    const early = plan.source === 'early';
    // What they have from that day: a gift or a friend's month, or the plan a store bills them for.
    const given = plan.next?.find(n => n.from === plan.expiresAt);
    const paid = plan.billed && (plan.billed.autoRenewing || Date.parse(plan.billed.expiresAt ?? '') > end.getTime()) ? plan.billed : null;
    const after = given?.plan ?? paid?.plan;
    if (after === plan.plan) return [];
    const then = after && (given
      ? `${PLAN_NAME[after]} ${given.days === null ? 'starts' : 'goes on'} that day, from ${given.source === 'reward' ? "a friend's invite" : 'your gift'}. Nothing is charged.`
      : paid?.autoRenewing ? `After that you're on ${PLAN_NAME[after]}, which ${STORE_NAME[paid.source === 'apple' ? 'apple' : 'play']} bills you for.`
      : `After that you're on the ${PLAN_NAME[after]} you've paid for, until ${shortDay(new Date(paid?.expiresAt ?? ''))}.`);
    return [{
      id: `plan-end:${key}`,
      tone: 'info',
      icon: 'event_busy',
      title: `${plan.trial ? 'Your free month' : early ? `Your free ${name}` : name} ends on ${day}`,
      body: then ?? (plan.trial
        ? "It won't turn into a paid plan, so nothing is charged. Your records stay: you can read, export or delete them."
        : early ? "Nothing is charged. After that you're on Free unless you choose a plan, and your records stay."
        : "It won't renew. Your records stay: you can read, export or delete them, or restart in Membership."),
      action,
      rank: RANK.plan,
    }];
  }
  return [];
}

/**
 * Count your cash (from 1.8.0): a month or more since Cash was counted (or
 * added), and money went in or out of it since. Once a month until it's
 * counted again; counting starts it over. From 1.15.0 (Cash for everyone,
 * counted) also for everyone who hasn't counted it yet but took out cash in
 * the last month: once a month while they do.
 */
function cashNotes(input: NotificationInput): AppNotification[] {
  const cash = input.accounts?.[CASH_KEY];
  if (!cash) {
    const today = localDay(input.now);
    const since = addDays(today, -CASH_COUNT_DAYS);
    let taken = 0;
    for (const t of input.transactions) if (isWithdrawal(t) && dayOf(t) > since && dayOf(t) <= today) taken += t.amount;
    if (taken <= 0) return [];
    return [{
      id: `cash-count:new:${today.slice(0, 7)}`,
      tone: 'info',
      icon: 'payments',
      title: 'Count your cash',
      body: `You took out ${input.money(taken)} in cash in the last month. Count what's in your wallet, and from then on Wall·ette knows what's spent and what's still in hand.`,
      action: { kind: 'screen', screen: AppScreen.BANK_ACCOUNTS, section: 'cash' },
      rank: RANK.cash,
    }];
  }
  const last = cash.counted ?? cash.asOf?.slice(0, 10) ?? null;
  if (!last || !isDay(last)) return [];
  const days = Math.floor((input.now.getTime() - parseDay(last).getTime()) / DAY_MS);
  if (days < CASH_COUNT_DAYS) return [];
  const used = [...input.transactions, ...(input.cashMoves ?? [])].some(t => t.account === CASH_KEY && dayOf(t) > last);
  if (!used) return [];
  return [{
    id: `cash-count:${last}:${Math.floor(days / CASH_COUNT_DAYS)}`,
    tone: 'info',
    icon: 'payments',
    title: 'Count your cash',
    body: `Last counted on ${shortDay(parseDay(last))}. Count what's in your wallet, and any difference becomes one entry.`,
    action: { kind: 'screen', screen: AppScreen.BANK_ACCOUNTS, section: 'cash' },
    rank: RANK.cash,
  }];
}

/**
 * Review's questions (from 1.15.0): payees whose payments aren't sorted, the
 * one-time questions, and entries waiting for evidence. One note a week
 * while there are any, so it nudges without nagging; the reports say
 * Provisional until they're answered.
 */
function reviewNotes({ review, now, money }: NotificationInput): AppNotification[] {
  if (!review || (review.questions <= 0 && review.waiting <= 0)) return [];
  // The week's Monday, so the note is new once a week.
  const today = localDay(now);
  const monday = addDays(today, -((parseDay(today).getDay() + 6) % 7));
  const { questions, payees, stillToSort, waiting } = review;
  const parts = [
    payees > 0 ? `${payees} ${plural(payees, 'payee')} to sort` : '',
    questions > payees ? `${questions - payees} one-time ${plural(questions - payees, 'question')}` : '',
    waiting > 0 ? `${waiting} ${plural(waiting, 'entry', 'entries')} awaiting evidence` : '',
  ].filter(Boolean);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  return [{
    id: `review:${monday}`,
    tone: 'info',
    icon: 'rule',
    title: questions > 0 ? `${questions} ${plural(questions, 'question')} waiting in Review` : `${waiting} awaiting evidence in Review`,
    body: `${list.replace(/^./, c => c.toUpperCase())}${stillToSort > 0 ? `, ${money(stillToSort)} in all` : ''}. Reports stay Provisional until they're answered.`,
    action: { kind: 'screen', screen: AppScreen.MONEY_MOVED },
    rank: RANK.review,
  }];
}

/** The reminders the phone can also show (Alerts: reminders and review nudges, from 1.15.0). */
export const reminderAlerts = (input: Pick<NotificationInput, 'now' | 'money' | 'transactions' | 'accounts' | 'cashMoves' | 'review'>): AppNotification[] => [
  ...cashNotes(input as NotificationInput),
  ...reviewNotes(input as NotificationInput),
];

/**
 * Budgets nearly used or over this month, and today's spending over the
 * daily limit: the notes the phone can also show as alerts
 * (services/phoneNotifications.ts).
 */
export const budgetAlerts = (input: Pick<NotificationInput, 'counted' | 'budgetLines' | 'dailyLimit' | 'now' | 'money'>): AppNotification[] =>
  budgetNotes(input as NotificationInput);

/**
 * Shared: someone you share with asked about your entries (one note per
 * share, news again with each new question), or the owner of a share you
 * see answered you (for two weeks).
 */
function shareNotes(input: NotificationInput): AppNotification[] {
  const out: AppNotification[] = [];
  for (const s of input.shared?.asked ?? []) {
    if (!s.questions.length) continue;
    const newest = [...s.questions].sort((a, b) => b.askedAt.localeCompare(a.askedAt))[0];
    const n = s.questions.length;
    out.push({
      id: `share-asked:${s.shareId}:${newest.id}`,
      tone: 'info',
      icon: 'forum',
      title: n === 1 ? `${s.who} asked about an entry` : `${s.who} asked about ${n} entries`,
      body: n === 1 ? `${newest.payee}: answer in Shared.` : `The newest is ${newest.payee}. Answer them in Shared.`,
      at: new Date(newest.askedAt),
      action: { kind: 'screen', screen: AppScreen.SHARED },
      rank: RANK.asked,
    });
  }
  const since = input.now.getTime() - ANSWER_DAYS * DAY_MS;
  for (const s of input.shared?.answered ?? []) {
    for (const q of s.questions) {
      const at = new Date(q.answeredAt);
      if (!(at.getTime() >= since)) continue;
      out.push({
        id: `share-answered:${q.id}:${q.answeredAt}`,
        tone: 'good',
        icon: 'mark_chat_read',
        title: `${s.owner} answered you`,
        body: `About ${q.payee}. Open ${s.owner}'s money in Shared to read it.`,
        at,
        action: { kind: 'screen', screen: AppScreen.SHARED },
        rank: RANK.answered,
      });
    }
  }
  return out;
}

/** Splitz's rupees, exact, without ".00" on whole rupees. */
const splitzRupees = (paise: number): string =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/**
 * Splitz: a friend reminded you to settle up (while you still owe them), or
 * says they paid you by UPI and waits for your word that it arrived.
 */
function splitzNotes(input: NotificationInput): AppNotification[] {
  return (input.splitz ?? []).map(a => {
    // A pair is named after the friend: "in Sameer" would read oddly.
    const where = a.group === a.who ? '' : ` in ${a.group}`;
    return a.kind === 'reminder'
      ? {
        id: `splitz:${a.id}`, tone: 'warn' as const, icon: 'notifications_active',
        title: `${a.who} reminded you to settle up`,
        body: `You owe ${a.who} ${splitzRupees(a.amount)}${where}. Settle up in Splitz.`,
        at: new Date(a.at), action: { kind: 'screen' as const, screen: AppScreen.HUB }, rank: RANK.splitz,
      }
      : {
        id: `splitz:${a.id}`, tone: 'info' as const, icon: 'qr_code_2',
        title: `${a.who} says they paid ${a.paidTo ?? 'you'}`,
        body: `${splitzRupees(a.amount)} by UPI${where}. Confirm it in Splitz once it's in your account.`,
        at: new Date(a.at), action: { kind: 'screen' as const, screen: AppScreen.HUB }, rank: RANK.splitz,
      };
  });
}

/** Every notification that applies now, most important first. */
export function buildNotifications(input: NotificationInput): AppNotification[] {
  return [
    ...messageNotes(input),
    ...securityNotes(input),
    ...planNotes(input),
    ...budgetNotes(input),
    ...splitzNotes(input),
    ...shareNotes(input),
    ...walletNotes(input),
    ...dueNotes(input),
    ...dataNotes(input),
    ...cashNotes(input),
    ...reviewNotes(input),
    ...appNotes(input),
  ]
    .sort((a, b) => a.rank - b.rank || (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0))
    .slice(0, MAX_SHOWN);
}

// ── What this device has seen ─────────────────────────────────────────────

export interface NotificationState {
  /** id → when it was first seen (ms). */
  seen: Record<string, number>;
  /** id → when it was dismissed (ms). */
  dismissed: Record<string, number>;
}

/** Seen notifications stay under "Earlier" this long. */
const EARLIER_DAYS = 14;
/** Records of notifications that no longer apply are dropped after this long. */
const KEEP_DAYS = 60;

export const emptyState = (): NotificationState => ({ seen: {}, dismissed: {} });

/** Ends in `_<uid>`, so sign-out removes it (services/session.ts). */
export const storageKey = (uid: string): string => `walletNotifications_${uid}`;

export function loadState(uid: string, storage: Pick<Storage, 'getItem'> = personal()): NotificationState {
  try {
    const raw = JSON.parse(storage.getItem(storageKey(uid)) ?? 'null');
    if (raw && typeof raw.seen === 'object' && typeof raw.dismissed === 'object') {
      return { seen: { ...raw.seen }, dismissed: { ...raw.dismissed } };
    }
  } catch { /* storage unavailable or damaged */ }
  return emptyState();
}

export function saveState(uid: string, state: NotificationState, storage: Pick<Storage, 'setItem'> = personal()): void {
  try { storage.setItem(storageKey(uid), JSON.stringify(state)); } catch { /* storage unavailable */ }
}

/** Not seen yet ("New"), and seen in the last two weeks ("Earlier"); dismissed ones left out. */
export function arrange(list: AppNotification[], state: NotificationState, now: number): { fresh: AppNotification[]; earlier: AppNotification[] } {
  const fresh: AppNotification[] = [];
  const earlier: AppNotification[] = [];
  for (const n of list) {
    if (n.id in state.dismissed) continue;
    const seenAt = state.seen[n.id];
    if (seenAt === undefined) fresh.push(n);
    else if (now - seenAt <= EARLIER_DAYS * DAY_MS) earlier.push(n);
  }
  return { fresh, earlier };
}

/** Records `ids` as seen now, keeping when each was first seen. */
export function markSeen(state: NotificationState, ids: string[], now: number): NotificationState {
  const seen = { ...state.seen };
  for (const id of ids) if (seen[id] === undefined) seen[id] = now;
  return { ...state, seen };
}

export function dismiss(state: NotificationState, id: string, now: number): NotificationState {
  return { seen: { ...state.seen, [id]: state.seen[id] ?? now }, dismissed: { ...state.dismissed, [id]: now } };
}

/** Drops records older than two months, unless the notification still applies. */
export function prune(state: NotificationState, current: string[], now: number): NotificationState {
  const live = new Set(current);
  const keep = (record: Record<string, number>) =>
    Object.fromEntries(Object.entries(record).filter(([id, at]) => live.has(id) || now - at <= KEEP_DAYS * DAY_MS));
  return { seen: keep(state.seen), dismissed: keep(state.dismissed) };
}
