import React from 'react';
import { AppScreen } from '../../types';
import { tick } from '../../utils/haptics';
import { Mascot } from '../ui/Brand';
import Garden from '../ui/Garden';
import PageHeader from '../ui/PageHeader';
import { usePlan } from '../../services/plan';

/**
 * Ask Wall-ette: questions about your money, answered in plain words. It
 * isn't built yet, so its button opens a page that says so (3 Dec 2026
 * review); nothing on it pretends to answer. On phones and tablets the button
 * sits left of the bell on every tab; desktops have it in the rail.
 */
export const AskButton: React.FC<{ onNavigate: (screen: AppScreen) => void; className?: string }> = ({ onNavigate, className = '' }) => (
  <button
    type="button"
    onClick={() => { tick(); onNavigate(AppScreen.ASK); }}
    aria-label="Ask Wall-ette, coming soon"
    className={`relative flex items-center justify-center rounded-full h-10 w-10 border border-premium-charcoal/[0.08] bg-white/50 text-lavender hover:bg-white transition-colors shrink-0 ${className}`}
  >
    <span className="material-symbols-outlined icon-fill text-[20px]" aria-hidden="true">forum</span>
  </button>
);

const EXAMPLES = [
  'How much did I spend on food in the last three months?',
  'Which subscriptions went up this year?',
  'Can I afford a trip in March?',
];

const AskWallette: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  // Ask Wall·ette joins Plus when it ships ("Plan Free, Essential and Plus").
  const { live } = usePlan();
  return (
  <div className="relative flex min-h-page w-full flex-col max-w-[430px] md:max-w-2xl lg:max-w-3xl mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg">
    <Garden />
    <PageHeader title="Ask Wall-ette" onBack={onBack} />
    <div className="relative px-6 lg:px-8 pt-6 flex flex-col items-center text-center">
      <Mascot pose="think" height={132} />
      <span className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-lavender-light text-lavender px-3 py-1 text-[11px] font-bold uppercase tracking-widest">
        <span className="material-symbols-outlined icon-fill text-[14px]" aria-hidden="true">schedule</span>
        Coming soon
      </span>
      <h1 className="mt-3 font-display text-[22px] font-bold text-premium-charcoal tracking-tight">Ask about your money in plain words</h1>
      <p className="mt-2 text-[14px] text-muted-taupe leading-relaxed max-w-sm">
        Type a question, and Wall-ette will answer it from your own entries, on your phone. It isn't ready yet; What's new will say when it is.
        {live && ' It comes with Plus.'}
      </p>
      <ul className="mt-6 w-full max-w-sm space-y-2 text-left" aria-label="Questions you'll be able to ask">
        {EXAMPLES.map(q => (
          <li key={q} className="flex items-start gap-3 rounded-2xl border border-dashed border-premium-charcoal/[0.14] bg-white/60 px-4 py-3">
            <span className="material-symbols-outlined text-[18px] text-lavender mt-0.5" aria-hidden="true">chat_bubble</span>
            <span className="text-[14px] text-premium-charcoal leading-snug">“{q}”</span>
          </li>
        ))}
      </ul>
    </div>
  </div>
  );
};

export default AskWallette;
