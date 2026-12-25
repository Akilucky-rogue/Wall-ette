import React from 'react';
import type { Closed } from '../../services/noticeRules';
import { Mascot } from '../ui/Brand';
import { Paragraphs, ReachUs } from './FromUs';

/**
 * In place of the app while the owner has closed Wall·ette
 * (scripts/emergency.mjs close, docs/DATA_LEAK.md), signed in or not: what he
 * has written about it, or these words until he has. The app opens by itself
 * when Wall·ette does (services/notices.ts watchMessage).
 */
const ClosedForNow: React.FC<{ closed: Closed }> = ({ closed }) => (
  <div role="alert" className="min-h-page bg-zen-bg flex justify-center pt-[var(--sat)] pb-[var(--sab)]">
    <div className="w-full max-w-[380px] flex flex-col items-center justify-center px-6 py-8 text-center">
      <Mascot pose="review" height={128} />
      <h1 className="mt-5 font-display font-bold text-[22px] leading-tight text-premium-charcoal">{closed.title ?? 'Wall·ette is closed for now'}</h1>
      <div className="mt-2 mb-6 space-y-2.5">
        <Paragraphs
          text={closed.text ?? "We closed it while we look into a problem. We'll write more here as soon as we know more."}
          className="text-[14px] leading-relaxed text-muted-taupe"
        />
        <p className="text-[14px] leading-relaxed text-muted-taupe">Your wallet opens here by itself when we're back.</p>
      </div>
      <ReachUs />
    </div>
  </div>
);

export default ClosedForNow;
