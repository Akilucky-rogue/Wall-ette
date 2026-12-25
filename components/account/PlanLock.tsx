import React from 'react';
import { openPlans } from '../../services/planSheet';
import { useNotices } from '../../services/notices';
import { usePlan } from '../../services/plan';
import { FEATURE_PLAN, limitsOf, nextPlanFor, PLAN_LIMITS, PRICES, type Access, type Feature, type PlanId, type PlanLimits } from '../../services/planRules';
import { Card } from '../ui/Paper';
import { stepUp } from './planWords';

/**
 * Why something is locked ("Plan Free, Essential and Plus", the Features
 * tab): a feature of a paid plan, or a limit the plan has reached (its bank
 * accounts, cards, wallets, months, category limits, goals, shares).
 */
export type LockReason =
  | Exclude<Feature, 'bill-reminders' | 'balance-trend' | 'priority-support'>
  | 'bank-account' | 'card' | 'wallet' | 'history' | 'read-only'
  | 'category-limit' | 'goal' | 'shares' | 'profiles';

export const PLAN_NAME: Readonly<Record<PlanId, string>> = { essential: 'Essential', plus: 'Plus' };
const TIER_NAME: Readonly<Record<Access, string>> = { free: 'Free', essential: 'Essential', plus: 'Plus', open: 'Plus' };

interface LockText { icon: string; title: string; line: string; plan: PlanId }

const count = (n: number, one: string, many: string): string => (n === 1 ? `one ${one}` : `${n} ${many}`);
const limitText = (p: PlanId, limit: keyof PlanLimits, one: string, many: string): string =>
  Number.isFinite(PLAN_LIMITS[p][limit]) ? count(PLAN_LIMITS[p][limit], one, many) : `every ${one}`;

/** What a feature of a paid plan is, in a line. */
const FEATURE_TEXT: Readonly<Record<Exclude<LockReason, 'bank-account' | 'card' | 'wallet' | 'history' | 'read-only' | 'category-limit' | 'goal' | 'shares' | 'profiles'>, { icon: string; title: string; line: string }>> = {
  trends: { icon: 'insights', title: 'Trends are in Essential', line: 'Your spending month by month, over 12 months; every month with Plus.' },
  flow: { icon: 'account_tree', title: 'Flow is in Essential', line: 'Where your money came from and where it went, and your balance over 12 months.' },
  recurring: { icon: 'event_repeat', title: 'Recurring is in Essential', line: 'The bills and subscriptions found in your entries, what they cost a year, price rises, and a reminder the evening before each is due.' },
  'budget-plan': { icon: 'account_balance_wallet', title: 'The budget plan is in Essential', line: 'Groups, fixed items, a limit on every category, and closing and revising each month.' },
  'split-extras': { icon: 'receipt_long', title: 'This is in Essential', line: 'Itemised bills, monthly group costs, settle-up reminders, and a group\'s summary and export. Groups, splits and settling up stay on every plan.' },
  'display-currency': { icon: 'currency_exchange', title: 'Another currency is in Essential', line: 'Show amounts in any currency at live rates. Everything stays saved in rupees.' },
  accent: { icon: 'palette', title: 'Your own accent colour is in Essential', line: 'The preset themes and light or dark stay on every plan.' },
  story: { icon: 'auto_stories', title: 'Your money story is in Plus', line: 'Each month told: your income streams, what you kept, and where your money came from and went, for every month.' },
  rewind: { icon: 'history', title: 'Rewind is in Plus', line: 'Your whole recorded history by year: records, streaks and where it went.' },
  statements: { icon: 'description', title: 'Statements are in Plus', line: 'Cash flow, Budget and Net worth statements for any month or year, ready to print.' },
  'net-worth': { icon: 'savings', title: 'Net worth is in Plus', line: 'What you own and owe: investments from your CAS with daily prices, loans, FDs and things you own, and how it changed.' },
  documents: { icon: 'folder_open', title: 'Reading this document is in Plus', line: 'Your CAS, a lender\'s statement or the AIS, read into your investments, loans and TDS.' },
  household: { icon: 'family_restroom', title: 'Starting a household is in Plus', line: 'The family\'s view of everyone\'s month, with moves between members cancelled out, and household budgets. Joining a household stays on every plan.' },
  'tax-pack': { icon: 'receipt', title: 'The tax pack is in Plus', line: 'A financial year\'s salary, interest, capital gains and deduction lines, worked out for your CA.' },
  ask: { icon: 'forum', title: 'Ask Wall·ette is in Plus', line: 'Questions about your money in plain words, answered on your phone from your own entries.' },
};

/**
 * What a lock says, and the cheapest plan that opens it, for someone on
 * `access`: a limit names the next plan with more of it ("Essential holds 2
 * bank accounts" after Free's one).
 */
export function lockInfo(reason: LockReason, access: Access): LockText {
  const on = TIER_NAME[access];
  const have = limitsOf(access);
  const next = (limit: keyof PlanLimits): PlanId => nextPlanFor(access, limit) ?? 'plus';
  switch (reason) {
    case 'bank-account': {
      const p = next('bankAccounts');
      return { icon: 'account_balance', plan: p, title: `${on} holds ${count(have.bankAccounts, 'bank account', 'bank accounts')}`, line: `This statement is from another account. ${PLAN_NAME[p]} holds ${limitText(p, 'bankAccounts', 'bank account', 'bank accounts')}.` };
    }
    case 'card': {
      const p = next('cards');
      return have.cards === 0
        ? { icon: 'credit_card', plan: p, title: `Card statements are in ${PLAN_NAME[p]}`, line: `${PLAN_NAME[p]} holds ${limitText(p, 'cards', 'card', 'cards')}, and Plus every one. Until then a card bill paid from your bank counts as one line of card spending.` }
        : { icon: 'credit_card', plan: p, title: `${on} holds ${count(have.cards, 'card', 'cards')}`, line: `This statement is from another card. ${PLAN_NAME[p]} holds ${limitText(p, 'cards', 'card', 'cards')}.` };
    }
    case 'wallet': {
      const p = next('wallets');
      return have.wallets === 0
        ? { icon: 'wallet', plan: p, title: `Wallets are in ${PLAN_NAME[p]}`, line: `${PLAN_NAME[p]} lists ${limitText(p, 'wallets', 'wallet', 'wallets')} among your accounts, and Plus every one. The money you put in them is counted either way.` }
        : { icon: 'wallet', plan: p, title: `${on} lists ${count(have.wallets, 'wallet', 'wallets')}`, line: `${PLAN_NAME[p]} lists ${limitText(p, 'wallets', 'wallet', 'wallets')}. The money in the others is counted either way.` };
    }
    case 'history': {
      const p = next('months');
      return { icon: 'calendar_month', plan: p, title: `${on} shows the last ${have.months} months`, line: p === 'essential'
        ? `Your older entries stay in Vault. Essential shows ${PLAN_LIMITS.essential.months} months, and Plus every month.`
        : 'Your older entries stay in Vault. Plus shows every month.' };
    }
    case 'read-only': {
      const p = access === 'free' ? 'essential' : 'plus';
      return { icon: 'lock', plan: p, title: `Read-only on ${on}`, line: `It's in an account or card past ${on}'s limit. It stays saved, and ${PLAN_NAME[p]} makes it editable again.` };
    }
    case 'category-limit':
      return { icon: 'tune', plan: 'essential', title: `${on} sets ${have.categoryLimits} category limits`, line: 'Essential sets a limit on every category, with the budget plan.' };
    case 'goal':
      return { icon: 'flag', plan: 'essential', title: `${on} keeps one savings goal`, line: 'Essential and Plus keep as many goals as you like.' };
    case 'shares': {
      const p = next('shares');
      return { icon: 'group_add', plan: p, title: `${on} shares with ${have.shares} people`, line: `${PLAN_NAME[p]} shares with up to ${PLAN_LIMITS[p].shares}. Or stop sharing with someone to add someone else.` };
    }
    case 'profiles':
      return { icon: 'switch_account', plan: 'plus', title: 'Profiles you manage are in Plus', line: `A family member who doesn't use the app, a business or an HUF, each with its own wallet: up to ${PLAN_LIMITS.plus.profiles} with Plus.` };
    default: {
      const t = FEATURE_TEXT[reason];
      return { ...t, plan: FEATURE_PLAN[reason] };
    }
  }
}

/** "Essential · from ₹49 a month", or "Plus · ₹79 a month", whose price doesn't go up. */
export const planPriceLabel = (p: PlanId): string => `${PLAN_NAME[p]} · ${stepUp(p) ? 'from ' : ''}₹${PRICES[p].monthly} a month`;

/**
 * Shown in place of what the member's plan doesn't open, once paid plans are
 * switched on: what it is, and the cheapest plan that has it. The button
 * opens the shared sheet (services/planSheet.ts) with that plan chosen. A
 * child's account can't buy one, so it isn't asked to.
 */
const PlanLock: React.FC<{ reason: LockReason; compact?: boolean; className?: string }> = ({ reason, compact = false, className = '' }) => {
  const { access } = usePlan();
  const { child } = useNotices();
  const w = lockInfo(reason, access);
  return (
    <Card flush className={`${compact ? 'p-4' : 'p-6 text-center'} ${className}`}>
      <div className={compact ? 'flex items-start gap-3' : 'flex flex-col items-center'}>
        <div className={`${compact ? 'w-9 h-9' : 'w-12 h-12 mb-3'} rounded-2xl bg-sage-light flex items-center justify-center shrink-0`}>
          <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">{w.icon}</span>
        </div>
        <div className={compact ? 'flex-1 min-w-0' : ''}>
          <p className="text-[15px] font-display font-semibold text-premium-charcoal">{w.title}</p>
          <p className="text-[13px] text-muted-taupe leading-relaxed mt-1">{w.line}</p>
          {!child && (
            <button
              onClick={() => openPlans(reason)}
              className={`${compact ? 'mt-3' : 'mt-4'} px-5 py-2.5 rounded-full bg-sage text-white text-[13px] font-semibold shadow-soft`}
            >
              See {planPriceLabel(w.plan)}
            </button>
          )}
        </div>
      </div>
    </Card>
  );
};

export default PlanLock;
