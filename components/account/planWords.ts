import { IS_IOS } from '../../utils/platform';
import { indiaDay } from '../../services/noticeRules';
import { billedOf, billsOf, isGiven, PLAN_LIMITS, STORE_NAME, storeTitle, type Entitlement, type PlanId } from '../../services/planRules';

/** What the plans sheet and the notice before paid plans start both say, as wall-ette.com/pricing does. */

/** An amount as the stores write it, without ".00" on whole ones. */
export const money = (n: number, currency = 'INR'): string => {
  const digits = Number.isInteger(n) ? 0 : 2;
  return n.toLocaleString('en-IN', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits });
};

/** "15 Apr 2027", on this phone's clock; null with no date. */
export const day = (iso: string | null | undefined): string | null => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

/**
 * What Free holds ("Plan Free, Essential and Plus", the Features tab).
 * iPhones keep other apps' notifications private, so there Free has no
 * payments from them.
 */
export const FREE_HOLDS: readonly string[] = [
  IS_IOS ? 'Typed entries and Cash' : 'Typed entries, Cash and payments from your apps',
  'One bank account, with the balance check',
  `Left to spend, a monthly budget and ${PLAN_LIMITS.free.categoryLimits} category limits`,
  `Pulse for the last ${PLAN_LIMITS.free.months} months`,
  'Splitz groups, splits and settling up',
];

/** The last day of Plus for someone it was given to (a gift, a friend's month, joining before paid plans), one after another, 'YYYY-MM-DD'; null for anyone else. */
export function freePlusUntil(e: Entitlement | null): string | null {
  if (e?.plan !== 'plus' || !isGiven(e)) return null;
  let until = e.expiresAt;
  for (const n of e.next ?? []) {
    if (n.plan !== 'plus' || !n.until || n.from !== until) break;
    until = n.until;
  }
  return indiaDay(until);
}
/** The last day of what someone has because they joined before paid plans started. */
export const earlyEnd = (e: Entitlement | null): string | null => (e?.source === 'early' && e.plan === 'plus' ? indiaDay(e.expiresAt) : null);

// ── Gifts and friends' months, which take turns (functions/src/grants.ts) ──

const NAME: Record<PlanId, string> = { essential: 'Essential', plus: 'Plus' };
const howLong = (months: number): string => (months === 1 ? 'a month' : months === 12 ? 'a year' : months % 12 === 0 ? `${months / 12} years` : `${months} months`);

/** They have a gift or a friend's month: running now, or still to come. */
export const givenLeft = (e: Entitlement | null): boolean => e?.source === 'gift' || e?.source === 'reward' || (e?.next ?? []).length > 0;

/** What to say before an account is deleted: that a store goes on charging for a plan, and that time left on a gift goes too. Null where there's none. */
export function deletingSays(e: Entitlement | null): { billed: string | null; given: string | null } {
  const goesOn = billsOf(e).filter(b => b.autoRenewing)
    .map(b => ` It keeps renewing with ${STORE_NAME[b.source]} until you cancel it ${b.source === 'apple' ? 'in Settings → your name → Subscriptions' : 'there'}.`);
  return {
    billed: goesOn.length ? `Deleting your account doesn't cancel your plan.${goesOn.join('')}` : null,
    given: givenLeft(e) ? "The time left on what you were given goes with the account. A code that's been used doesn't work again." : null,
  };
}

/** What someone was given that comes after the plan open now, in its order, and when. */
export function comingUp(e: Pick<Entitlement, 'next'> | null): { title: string; text: string }[] {
  const next = e?.next ?? [];
  return next.map((n, i) => {
    const name = NAME[n.plan];
    const whose = n.source === 'reward' ? "From a friend's invite" : 'Your gift';
    const starts = n.days === null ? 'starts' : 'goes on';
    return {
      title: n.days !== null ? `The rest of your ${name}, ${n.days} ${n.days === 1 ? 'day' : 'days'}` : n.months ? `${name} for ${howLong(n.months)}` : name,
      text: n.from && n.until ? `${whose}: ${day(n.from)} to ${day(n.until)}.` : `${whose}. It ${starts} ${i === 0 ? 'when the plan you pay for ends' : 'after that'}.`,
    };
  });
}

/** What a gift or student code opened, as the server answered (services/spread.ts Redeemed). */
export interface Opened {
  plan?: PlanId;
  months?: number | null;
  from?: string | null;
  until?: string | null;
}
/**
 * What to say once a gift's code is typed: that it's open; from when, if it
 * comes after a plan they have; or that it waits for the plan they pay for,
 * and that the store goes on charging them for that until they cancel it.
 */
export function giftSaid(r: Opened, plan: Entitlement | null): string {
  const name = NAME[r.plan ?? 'essential'];
  if (r.from === null) {
    const paying = billedOf(plan);
    const cancel = paying?.source === 'apple' ? ', in Settings → your name → Subscriptions' : ' there';
    return `Saved: ${r.months ? `${howLong(r.months)} of ` : ''}${name}. It starts when the plan you pay for ends.${paying?.autoRenewing ? ` ${storeTitle(paying.source)} goes on charging you until you cancel${cancel}.` : ''}`;
  }
  const until = r.until ? ` until ${day(r.until)}` : '';
  if (r.from && plan?.next?.some(n => n.from === r.from)) return `Saved: ${name} from ${day(r.from)}${until}, after the plan you have now.`;
  const then = plan?.next?.[0];
  const goesOn = then && then.days !== null && then.until && then.from === r.until ? ` Your ${NAME[then.plan]} goes on after that, until ${day(then.until)}.` : '';
  return `Done: ${name}${until}.${goesOn}`;
}
