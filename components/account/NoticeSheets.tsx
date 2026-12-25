import React, { useId, useState } from 'react';
import { AppScreen } from '../../types';
import { indiaDay, longDay, shortDay } from '../../services/noticeRules';
import { acceptTerms, closeNotice, useNotices } from '../../services/notices';
import { usePlan } from '../../services/plan';
import { PLAN_LIMITS, PRICES, TRIAL_DAYS } from '../../services/planRules';
import { openPlans } from '../../services/planSheet';
import { IS_IOS } from '../../utils/platform';
import { PRIVACY_URL, TERMS_URL } from '../../utils/site';
import { Paragraphs, ReachUs } from '../app/FromUs';
import { primaryButton, secondaryButton, Sheet } from '../hub/common';
import { earlyEnd, FREE_HOLDS, money } from './planWords';

const Points: React.FC<{ title: string; items: readonly string[]; icon?: string }> = ({ title, items, icon = 'check' }) => (
  <section>
    <h4 className="text-[13px] font-semibold text-premium-charcoal">{title}</h4>
    <ul className="mt-1.5 space-y-1.5">
      {items.map(item => (
        <li key={item} className="flex items-start gap-2 text-[13px] text-muted-taupe leading-snug">
          {/* Important, or styles.css's 24px for every icon wins and the tick sits below its line. */}
          <span className="material-symbols-outlined text-sage !text-[16px] mt-px" aria-hidden="true">{icon}</span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  </section>
);

/**
 * A message from Wall·ette: something members should know has happened
 * (docs/DATA_LEAK.md). It opens by itself until it has been closed once; the
 * bell opens it again until it's taken back.
 */
export const MessageSheet: React.FC = () => {
  const { message } = useNotices();
  if (!message) return null;
  return (
    <Sheet key={message.id} title="A message from Wall·ette" icon="mail" onClose={closeNotice}>
      <div className="space-y-5">
        <div className="space-y-2.5">
          <h4 className="font-display font-bold text-[17px] leading-snug text-premium-charcoal">{message.title}</h4>
          <Paragraphs text={message.text} className="text-[14px] text-premium-charcoal leading-relaxed" />
          <p className="text-[12px] text-muted-taupe">Sent on {longDay(indiaDay(new Date(message.at).toISOString())!)}</p>
        </div>
        <ReachUs />
        <button onClick={() => closeNotice()} className={primaryButton}>Got it</button>
      </div>
    </Sheet>
  );
};

/**
 * Before paid plans start, once to each member: the day, until when Plus is
 * free for them (they joined before it), what stays free, what changes, the
 * prices, and how to take a copy of their records (services/noticeRules.ts).
 * It opens by itself; the bell and Account → Membership open it again.
 */
export const PlansNoticeSheet: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const { startsOn, earlyUntil, child } = useNotices();
  if (!startsOn) return null;
  const months = PLAN_LIMITS.free.months;
  return (
    <Sheet title="Paid plans start soon" icon="event_upcoming" onClose={closeNotice}>
      <div className="space-y-5">
        <p className="text-[14px] text-premium-charcoal leading-relaxed">
          <strong className="font-semibold">Paid plans start on {longDay(startsOn)}.</strong>{' '}
          {earlyUntil && `You joined before then, so Plus is free for you until ${longDay(earlyUntil)}: it needs no payment details, and it doesn't renew. After that, `}
          Wall·ette stays free to use, with limits. Nobody is charged unless they choose a plan.
        </p>
        <Points title="What stays free" items={FREE_HOLDS} />
        <Points
          title={`What changes ${earlyUntil ? `after ${shortDay(earlyUntil)}` : 'that day'}, on Free`}
          icon="arrow_forward"
          items={[
            'Your other bank accounts, cards and wallets stay saved and readable. Adding to them needs a paid plan.',
            `Pulse, reports and new entries cover the last ${months} months. Older entries stay in Vault.`,
            'Trends, Flow and recurring bills need Essential. Cash flow, net worth, investments, profiles and the tax pack need Plus.',
          ]}
        />
        <Points
          title="What the plans cost"
          icon="sell"
          items={[
            `Essential ${money(PRICES.essential.monthly)} a month, or ${money(PRICES.essential.yearly)} a year.`,
            `Plus ${money(PRICES.plus.monthly)} a month, or ${money(PRICES.plus.yearly)} a year.`,
            `${IS_IOS ? 'The first month on either is' : `The first ${TRIAL_DAYS} days on either are`} ₹0, with payment details needed to start. A plan renews until you cancel, which you can do at any time.`,
          ]}
        />
        <Points title="Your records" items={["Nothing you've added is deleted, and exporting is open on every plan."]} />
        <div className="space-y-2.5">
          <button onClick={() => closeNotice()} className={primaryButton}>Got it</button>
          {!child && <button onClick={() => { closeNotice(); openPlans(); }} className={secondaryButton}>See the plans</button>}
          <button onClick={() => { closeNotice(); onNavigate(AppScreen.EXPORT); }} className="w-full py-2 text-[13px] font-semibold text-sage">Export my records</button>
        </div>
      </div>
    </Sheet>
  );
};

const document_ = 'flex-1 min-h-[44px] rounded-2xl border border-sage-border bg-white px-3 text-[13px] font-semibold text-premium-charcoal shadow-sm flex items-center justify-center gap-1.5';

/**
 * New Terms of Use and Privacy Policy, for a member who accepted earlier
 * ones: read, agree, go on. "Not now" leaves reading, exporting and deleting
 * open; adding an entry, importing and choosing a plan ask again. On a
 * child's account their parent or guardian agrees.
 */
export const NewTermsSheet: React.FC = () => {
  const id = useId();
  const { termsVersion, plansStarted, child } = useNotices();
  const early = earlyEnd(usePlan().entitlement);
  const [agreed, setAgreed] = useState(false);
  if (!termsVersion) return null;
  return (
    <Sheet title="Our terms have changed" icon="contract" onClose={closeNotice}>
      <div className="space-y-4">
        <p className="text-[14px] text-premium-charcoal leading-relaxed">
          The Terms of Use and the Privacy Policy were updated on {longDay(termsVersion)}. Please read them before you go on.
        </p>
        <div className="flex gap-2">
          {([['Terms of Use', TERMS_URL], ['Privacy Policy', PRIVACY_URL]] as const).map(([name, url]) => (
            <a key={name} href={url} target="_blank" rel="noopener noreferrer" className={document_}>
              {name}
              <span className="material-symbols-outlined text-sage text-[16px]" aria-hidden="true">open_in_new</span>
            </a>
          ))}
        </div>
        {plansStarted && (
          <Points
            title="Paid plans have started"
            items={[
              ...(early ? [`Plus is free for you until ${longDay(early)}, because you joined before they started. It needs no payment details, and it doesn't renew.`] : []),
              `${early ? 'After that, Free' : 'Free'} covers one bank account and the last ${PLAN_LIMITS.free.months} months in Pulse. What's beyond that stays saved and readable.`,
              'Nobody is charged unless they choose a plan. A plan renews until it\'s cancelled, and nothing is deleted when it ends.',
            ]}
          />
        )}
        <label htmlFor={id} className="flex items-start gap-3 cursor-pointer py-1">
          <input id={id} type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 w-5 h-5 accent-[var(--sage)] shrink-0" />
          <span className="text-[13px] text-premium-charcoal leading-relaxed">
            {child
              ? "I'm 18 or over and the parent or lawful guardian of the child whose account this is, and I agree to the Terms of Use and the Privacy Policy for them."
              : 'I agree to the Terms of Use and the Privacy Policy.'}
          </span>
        </label>
        <div className="space-y-2.5">
          <button onClick={acceptTerms} disabled={!agreed} className={primaryButton}>Agree and continue</button>
          <button onClick={() => closeNotice()} className={secondaryButton}>Not now</button>
        </div>
        <p className="text-[12px] text-muted-taupe leading-relaxed">
          Until {child ? 'they' : 'you'} agree, you can still see, export and delete everything. Adding an entry, importing and choosing a plan wait.
        </p>
      </div>
    </Sheet>
  );
};
