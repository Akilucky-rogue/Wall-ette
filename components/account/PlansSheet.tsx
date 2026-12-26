import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../context/AuthContext';
import { useBackHandler } from '../../utils/backStack';
import { billingStore, buy, loadOffers, restore, type Offer } from '../../services/billing';
import { applyEntitlement, setPreview, usePlan } from '../../services/plan';
import { closePlans } from '../../services/planSheet';
import {
  billedOf, changeOf, PRICES, startTerms, STORE_NAME, storeTitle, TRIAL_DAYS, yearCosts, yearlySaving,
  type Cycle, type PlanChange, type PlanId, type Store,
} from '../../services/planRules';
import { longDay } from '../../services/noticeRules';
import { askTerms, useNotices } from '../../services/notices';
import { startPlanReminder } from '../../services/phoneNotifier';
import { localDay } from '../../utils/dates';
import { PRIVACY_URL, TERMS_URL } from '../../utils/site';
import { lockInfo, type LockReason } from './PlanLock';
import { day, earlyEnd, FREE_HOLDS, freePlusUntil, givenLeft, money } from './planWords';

/** What each paid plan holds, as wall-ette.com/pricing lists it ("Plan Free, Essential and Plus", the Features tab). */
const HOLDS: Record<PlanId, string[]> = {
  essential: [
    'Everything in Free',
    '2 bank accounts, 2 cards and 2 wallets',
    '12 months in Pulse, with trends and Flow',
    'Recurring bills and subscriptions, with reminders',
    'The budget plan, with a limit on every category',
    'Itemised bills, monthly costs and summaries in Splitz',
  ],
  plus: [
    'Everything in Essential',
    'Every account, card and wallet, and every month',
    'Cash flow, Budget and Net worth statements',
    'Investments, loans and FDs, from your CAS and lenders',
    'Family, business and HUF profiles, and a household',
    'The tax pack for your CA, and sharing with 10 people',
    'Your money story, Rewind and priority support',
  ],
};
const NAME: Record<PlanId, string> = { essential: 'Essential', plus: 'Plus' };
const per = (c: Cycle) => (c === 'yearly' ? 'a year' : 'a month');

type Status =
  | { kind: 'loading' } | { kind: 'ready' } | { kind: 'web' } | { kind: 'soon' } | { kind: 'buying' } | { kind: 'restoring' }
  | { kind: 'pending' } | { kind: 'done'; text: string } | { kind: 'error'; text: string };

/** Where a plan billed by this store is changed, for someone looking at another device. */
const CHANGE_WHERE: Record<Store, string> = { play: 'in Wall·ette on your Android phone', apple: 'in Settings on your iPhone' };

/**
 * Essential and Plus, monthly or yearly, with the store's prices (Google
 * Play on Android, the App Store on iPhone) and the free month when the
 * store still offers it to this person. It opens on monthly and on the
 * cheapest plan that will do, and says what a year of each costs both ways.
 * Above the button is what the chosen plan costs, the largest figure on the
 * sheet (Apple asks for that, guideline 3.1.2), with the free month and the
 * day of the first charge under it. With a plan already, the button and the
 * line under it say exactly what a change does (planRules.ts changeOf): up
 * now, down at the renewal. A plan billed by the other store is changed
 * there. While Plus costs a member nothing (it was given: a gift, or joining
 * before paid plans started), there's nothing to buy. On iPhone the terms
 * Apple asks for are spelled out, with the Terms of Use and the privacy
 * policy. A child's account sees the plans and buys nothing.
 */
const PlansSheet: React.FC<{ reason: LockReason | null }> = ({ reason }) => {
  const uid = useAuth().user?.uid ?? null;
  const { entitlement, preview, live, access } = usePlan();
  const { startsOn, earlyUntil, child } = useNotices();
  const store = billingStore();
  const native = store !== null;
  const storeName = STORE_NAME[store ?? 'play'];
  const StoreName = storeTitle(store ?? 'play');
  // The plan a store bills them for, which is the one that's changed here: a gift waits for its end.
  const paying = billedOf(entitlement);
  const otherStore = store && paying && paying.source !== store ? paying.source : null;
  // Paid plans not switched on yet (config/app.plansLive): show them, sell nothing.
  const soon = !live && !preview;
  const current = paying?.cycle ? { plan: paying.plan, cycle: paying.cycle } : null;
  // The plan they're on now, bought or given.
  const mine = entitlement?.plan && access !== 'free' && access !== 'open' ? access : null;
  // Plus was given to them, until this day: nothing is sold to them meanwhile.
  const free = live && !preview ? freePlusUntil(entitlement) : null;
  // Nothing dearer than needed is chosen for anyone: a lock opens the sheet on
  // the cheapest plan that has what it locks, and the period starts on monthly.
  const [choice, setChoice] = useState<PlanId>(reason ? lockInfo(reason, access).plan : free ? 'plus' : current?.plan ?? 'essential');
  const [cycle, setCycle] = useState<Cycle>(current?.cycle ?? 'monthly');
  const [offers, setOffers] = useState<Offer[]>([]);
  const [status, setStatus] = useState<Status>(preview ? { kind: 'ready' } : soon ? { kind: 'soon' } : native ? { kind: 'loading' } : { kind: 'web' });

  useBackHandler(true, closePlans);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closePlans(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!native || preview || soon || child || free) return;
    let gone = false;
    loadOffers()
      .then(found => { if (!gone) { setOffers(found); setStatus(found.length ? { kind: 'ready' } : { kind: 'error', text: `${StoreName} has no Wall·ette plans for this phone yet.` }); } })
      .catch(() => { if (!gone) setStatus({ kind: 'error', text: `Couldn't load prices from ${storeName}. Check your connection and try again.` }); });
    return () => { gone = true; };
  }, [native, preview, soon, child, free, storeName, StoreName]);

  const offer = offers.find(o => o.plan === choice && o.cycle === cycle);
  const offerOf = (p: PlanId, c: Cycle) => offers.find(o => o.plan === p && o.cycle === c);
  const price = (p: PlanId) => offerOf(p, cycle)?.priceString ?? money(PRICES[p][cycle]);
  /** What a year of a plan costs both ways, at the store's own prices once it has given both. */
  const aYear = (p: PlanId): string => {
    const m = offerOf(p, 'monthly'), y = offerOf(p, 'yearly');
    const cost = yearCosts(m && y ? { monthly: m.price, yearly: y.price } : PRICES[p]);
    const currency = m && y ? m.currencyCode : undefined;
    return `A year costs ${money(cost.monthly, currency)} paid monthly, or ${money(cost.yearly, currency)} paid yearly.`;
  };
  const change: PlanChange = useMemo(() => changeOf(current, { plan: choice, cycle }), [current, choice, cycle]);
  // A test build's preview buys nothing, so it shows the free month every new member gets.
  const trial = offer?.trial ?? (preview ? (store === 'apple' ? '1 month' : `${TRIAL_DAYS} days`) : '');
  const busy = status.kind === 'buying' || status.kind === 'restoring';

  const apple = store === 'apple';
  // Whether the first charge is now or in a month is the store's to say.
  const start = change.kind === 'start' && (offer || preview) ? startTerms({ store: store ?? 'play', trial, today: localDay() }) : null;
  const terms = (): string | null => {
    const p = `${price(choice)} ${per(cycle)}`;
    if (otherStore) return `Your plan is billed by ${STORE_NAME[otherStore]}: change or cancel it ${CHANGE_WHERE[otherStore]}.`;
    switch (change.kind) {
      case 'start': return start?.how ?? null;
      case 'same': return paying?.autoRenewing ? `Renews on ${day(paying.expiresAt) ?? 'its renewal day'}.` : `Ends on ${day(paying?.expiresAt) ?? 'its last day'}; it won't renew.`;
      case 'upgrade-now': return apple
        ? 'Plus starts now. The App Store refunds the unused part of Essential, and Plus renews from today.'
        : 'Plus starts now. Google Play charges the difference for the rest of this period; your renewal day stays the same.';
      case 'switch-now': return apple
        ? `Starts now at ${p}. The App Store refunds the unused part of your current period.`
        : `Starts now at ${p}. The unused part of your current period is added on.`;
      case 'at-renewal': return `Starts at your next renewal${paying?.expiresAt ? `, on ${day(paying.expiresAt)}` : ''}. You keep ${NAME[current?.plan ?? 'plus']} ${current?.cycle === 'yearly' ? 'yearly' : 'monthly'} until then.`;
    }
  };
  const label = (): string => {
    if (status.kind === 'buying') return `Opening ${storeName}…`;
    if (otherStore) return `Billed by ${STORE_NAME[otherStore]}`;
    switch (change.kind) {
      case 'start': return `Start ${NAME[choice]}`;
      case 'same': return 'Your plan';
      case 'upgrade-now': return 'Move up to Plus now';
      case 'switch-now': return cycle === 'yearly' && current?.cycle === 'monthly' && choice === current?.plan ? 'Switch to yearly now' : `Switch to ${NAME[choice]} now`;
      case 'at-renewal': return 'Switch at renewal';
    }
  };
  const disabled = busy || change.kind === 'same' || (!preview && (!native || !offer || !uid || otherStore !== null));

  const choose = async () => {
    if (disabled || askTerms()) return;
    if (preview) {
      // Test builds: the preview follows the choice; nothing is bought.
      setPreview(choice === 'plus' ? 'plus' : current?.plan === 'plus' ? 'essential-after-plus' : 'essential');
      setStatus({ kind: 'done', text: `Preview: you're on ${NAME[choice]}. Nothing was bought.` });
      return;
    }
    if (!offer || !uid) return;
    setStatus({ kind: 'buying' });
    const result = await buy(offer, uid, entitlement);
    if (result.kind === 'done') {
      applyEntitlement(result.entitlement);
      const done = change.kind === 'at-renewal' ? `Done. ${NAME[choice]} ${cycle} starts at your next renewal.` : `You're on ${NAME[result.entitlement.plan ?? choice]}.`;
      setStatus({ kind: 'done', text: done });
      const at = await startPlanReminder(result.entitlement);
      if (at) setStatus({ kind: 'done', text: `${done} Your phone will remind you on ${longDay(localDay(at))}, before ${result.entitlement.trial ? 'the first charge' : 'it renews'}.` });
    } else if (result.kind === 'cancelled') setStatus({ kind: 'ready' });
    else if (result.kind === 'pending') setStatus({ kind: 'pending' });
    else if (result.kind === 'elsewhere') setStatus({ kind: 'error', text: "Your subscription is on another Google account. Change it in Google Play on that account, or sign this phone's Play Store into it." });
    else if (result.kind === 'other-store') setStatus({ kind: 'error', text: `Your plan is billed by ${STORE_NAME[result.store]}: change or cancel it ${CHANGE_WHERE[result.store]}.` });
    else if (result.kind === 'other-account') setStatus({ kind: 'error', text: `This ${apple ? 'Apple Account' : 'Google account'}'s subscription belongs to another Wall·ette account. Sign in with that account to use it.` });
    else if (result.kind === 'unverified') setStatus({ kind: 'error', text: apple
      ? "The App Store took the purchase, but Wall·ette couldn't confirm it yet. Tap Restore purchases in a moment; the purchase stays with your Apple Account."
      : "Google Play took the purchase, but Wall·ette couldn't confirm it yet. Tap Restore purchases in a moment. If it isn't confirmed within 3 days, Google Play cancels it and refunds any payment." });
    else setStatus({ kind: 'error', text: `${StoreName} didn't complete it, and nothing was charged. Try again.` });
  };

  const restorePurchases = async () => {
    if (busy) return;
    setStatus({ kind: 'restoring' });
    try {
      const found = await restore({ ask: true });
      applyEntitlement(found);
      setStatus(found?.plan ? { kind: 'done', text: `Restored: you're on ${NAME[found.plan]}.` } : { kind: 'error', text: apple ? 'No Wall·ette plan was found for the Apple Account on this iPhone.' : 'No Wall·ette plan was found for the Google account on this phone.' });
    } catch (e) {
      const code = typeof e === 'object' && e && 'code' in e ? String((e as { code: unknown }).code) : '';
      setStatus({ kind: 'error', text: /permission-denied/.test(code)
        ? `This ${apple ? 'Apple Account' : 'Google account'}'s subscription belongs to another Wall·ette account. Sign in with that account to use it.`
        : `Couldn't reach ${storeName}. Check your connection and try again.` });
    }
  };

  return createPortal(
    <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-[110]" onClick={closePlans}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="plans-title"
        className="bg-white w-full max-w-[460px] rounded-t-[32px] md:rounded-[32px] px-6 pt-6 pb-[calc(1.5rem_+_var(--sab))] animate-slide-up max-h-[92vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex justify-between items-start mb-3">
          <div>
            <h3 id="plans-title" className="text-lg font-display font-bold text-premium-charcoal">Plans</h3>
            {reason && <p className="text-[13px] text-muted-taupe mt-0.5">{lockInfo(reason, access).title}.</p>}
          </div>
          <button onClick={closePlans} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center shrink-0" aria-label="Close">
            <span className="material-symbols-outlined text-muted-taupe" aria-hidden="true">close</span>
          </button>
        </div>

        <div className="flex rounded-2xl bg-zen-bg p-1 shadow-pressed mb-4" role="radiogroup" aria-label="Billing period">
          {(['monthly', 'yearly'] as const).map(c => (
            <button
              key={c}
              role="radio"
              aria-checked={cycle === c}
              onClick={() => setCycle(c)}
              className={`flex-1 py-2 rounded-xl text-[13px] font-semibold transition-colors ${cycle === c ? 'bg-white shadow-soft text-premium-charcoal' : 'text-muted-taupe'}`}
            >
              {c === 'monthly' ? 'Monthly' : yearlySaving(choice) > 0 ? `Yearly · save ${yearlySaving(choice)}%` : 'Yearly'}
            </button>
          ))}
        </div>

        {/* Free: no purchase, for ever; the paid plans below. */}
        <div className="rounded-2xl border border-black/[0.06] bg-zen-bg/60 px-4 py-3 mb-3">
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-[15px] font-display font-bold text-premium-charcoal">
              Free
              {!mine && !soon && <span className="ml-2 align-middle text-[10px] font-sans font-semibold uppercase tracking-wider text-sage bg-sage-light rounded-full px-2 py-0.5">Your plan</span>}
            </span>
            <span className="text-[14px] font-semibold text-premium-charcoal tabular-nums shrink-0">₹0 <span className="text-[11px] font-normal text-muted-taupe">for ever</span></span>
          </span>
          <ul className="mt-2 space-y-1">
            {FREE_HOLDS.map(h => (
              <li key={h} className="flex items-start gap-2 text-[12px] text-muted-taupe leading-snug">
                <span className="material-symbols-outlined text-sage text-[15px] mt-px" aria-hidden="true">check</span>
                {h}
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-3" role="radiogroup" aria-label="Plan">
          {(['essential', 'plus'] as const).map(p => {
            const picked = choice === p;
            return (
              <button
                key={p}
                role="radio"
                aria-checked={picked}
                onClick={() => setChoice(p)}
                className={`w-full text-left rounded-2xl border px-4 py-3.5 transition-all ${picked ? 'border-sage ring-2 ring-sage/30 bg-sage-light/30' : 'border-black/[0.08]'}`}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-[15px] font-display font-bold text-premium-charcoal">
                    {NAME[p]}
                    {mine === p && <span className="ml-2 align-middle text-[10px] font-sans font-semibold uppercase tracking-wider text-sage bg-sage-light rounded-full px-2 py-0.5">Your plan</span>}
                  </span>
                  <span className="text-[14px] font-semibold text-premium-charcoal tabular-nums shrink-0">{price(p)} <span className="text-[11px] font-normal text-muted-taupe">{per(cycle)}</span></span>
                </span>
                <span className="block mt-1 text-[12px] text-premium-charcoal tabular-nums">{aYear(p)}</span>
                <ul className="mt-2 space-y-1">
                  {HOLDS[p].map(h => (
                    <li key={h} className="flex items-start gap-2 text-[12px] text-muted-taupe leading-snug">
                      <span className="material-symbols-outlined text-sage text-[15px] mt-px" aria-hidden="true">check</span>
                      {h}
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>

        {status.kind === 'soon' ? (
          <p className="mt-4 text-[13px] text-premium-charcoal leading-relaxed bg-sage-light/60 rounded-2xl p-4">
            {startsOn
              ? `Paid plans start on ${longDay(startsOn)}. Until then everything is free.${earlyUntil ? ` Then Plus is free for you until ${longDay(earlyUntil)}.` : ''}`
              : "Paid plans open soon. Until then everything is free, and we'll tell you before anything changes."}
          </p>
        ) : child ? (
          <p className="mt-4 text-[13px] text-premium-charcoal leading-relaxed bg-sage-light/60 rounded-2xl p-4">
            A plan can't be bought from a child's account. Everything in Free stays open, and nothing you've added is deleted.
          </p>
        ) : free ? (
          <p className="mt-4 text-[13px] text-premium-charcoal leading-relaxed bg-sage-light/60 rounded-2xl p-4">
            {free === earlyEnd(entitlement)
              ? `Plus is free for you until ${longDay(free)}, because you joined before paid plans started, so there's nothing to buy yet. If you choose a plan after that, your first ${apple ? 'month is' : `${TRIAL_DAYS} days are`} still ₹0, with payment details needed to start.`
              : `Plus is free for you until ${longDay(free)}, so there's nothing to buy yet.`}
          </p>
        ) : status.kind === 'web' ? (
          <p className="mt-4 text-[13px] text-premium-charcoal leading-relaxed bg-sage-light/60 rounded-2xl p-4">
            Plans are bought in the Android and iPhone apps, and work here too.
          </p>
        ) : (
          <>
            {change.kind !== 'same' && !otherStore && (
              <div className="mt-5 text-center">
                <p className="font-display font-bold text-[30px] leading-tight tabular-nums text-premium-charcoal">{price(choice)} <span className="text-[16px]">{per(cycle)}</span></p>
                {change.kind === 'start' && <p className="text-[13px] text-muted-taupe">{start?.when ?? '\u00a0'}</p>}
              </div>
            )}
            <button
              onClick={() => { void choose(); }}
              disabled={disabled}
              className="mt-4 w-full bg-sage text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {status.kind === 'loading' ? `Loading prices from ${storeName}…` : label()}
            </button>
            <p className="mt-2 text-[12px] text-muted-taupe leading-relaxed text-center">{terms()}</p>
            {givenLeft(entitlement) && !paying && (
              <p className="mt-2 text-[12px] text-premium-charcoal leading-relaxed text-center">What you were given waits while you pay for a plan, and goes on when that ends. None of it is lost.</p>
            )}
          </>
        )}

        {status.kind === 'pending' && <p role="status" className="mt-3 text-[13px] text-premium-charcoal bg-sand-light/70 rounded-2xl p-3">{apple ? 'The App Store is waiting for the payment, or for approval from whoever manages your Apple Account. Your plan opens as soon as it goes through.' : 'Google Play is waiting for the payment to go through. Your plan opens as soon as it does.'}</p>}
        {status.kind === 'done' && <p role="status" className="mt-3 text-[13px] text-sage font-semibold text-center">{status.text}</p>}
        {status.kind === 'error' && <p role="alert" className="mt-3 text-[13px] text-rose bg-rose-light/40 rounded-2xl p-3 leading-relaxed">{status.text}</p>}

        {native && !preview && !soon && !child && !free && (
          <button onClick={() => { void restorePurchases(); }} disabled={busy} className="mt-3 w-full text-[13px] font-semibold text-sage py-2 disabled:opacity-50">
            {status.kind === 'restoring' ? `Checking ${storeName}…` : 'Restore purchases'}
          </button>
        )}
        {!child && (
          <p className="mt-2 text-[11px] text-muted-taupe text-center leading-relaxed">
            New members get {apple ? '1 month' : `${TRIAL_DAYS} days`} at ₹0 on either paid plan, with payment details needed to start. When a plan ends you're back on Free: nothing is deleted, and export and deletion stay open on every plan.
          </p>
        )}
        {apple && !soon && !child && (
          <p className="mt-2 text-[11px] text-muted-taupe text-center leading-relaxed">
            Payment is charged to your Apple Account when you confirm. A plan renews automatically at the same price and period unless you cancel it at least 24 hours before the period ends.
          </p>
        )}
        {native && (
          <p className="mt-2 text-[11px] text-muted-taupe text-center">
            <button type="button" onClick={() => window.open(TERMS_URL, '_blank')} className="underline underline-offset-2">Terms of Use</button>
            <span aria-hidden="true"> · </span>
            <button type="button" onClick={() => window.open(PRIVACY_URL, '_blank')} className="underline underline-offset-2">Privacy Policy</button>
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default PlansSheet;
