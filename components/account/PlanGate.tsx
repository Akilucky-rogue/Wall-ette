import React from 'react';
import { AppScreen } from '../../types';
import { usePlan } from '../../services/plan';
import { opens, type Feature } from '../../services/planRules';
import PlanLock, { type LockReason } from './PlanLock';
import PageHeader from '../ui/PageHeader';
import Garden from '../ui/Garden';

/** Where Back goes, as the other pages name it. */
const BACK_LABEL: Partial<Record<AppScreen, string>> = { [AppScreen.ANALYSIS]: 'Back to Pulse', [AppScreen.DASHBOARD]: 'Back to Home' };

/**
 * A page that needs a paid plan's feature, in App.tsx: the page itself when
 * the member's plan has it, or while paid plans are switched off; otherwise
 * its title and what the plan that opens it adds. Adding entries and
 * importing need no gate: Free does both, within its limits.
 */
const PlanGate: React.FC<{
  feature: Feature & LockReason;
  title: string;
  back: AppScreen;
  onNavigate: (screen: AppScreen) => void;
  children: React.ReactNode;
}> = ({ feature, title, back, onNavigate, children }) => {
  const { access } = usePlan();
  if (opens(access, feature)) return <>{children}</>;
  return (
    <div className="relative flex min-h-page w-full flex-col max-w-[430px] md:max-w-2xl lg:max-w-3xl mx-auto pb-32 lg:pb-12 bg-zen-bg">
      <Garden />
      <PageHeader title={title} onBack={() => onNavigate(back)} backLabel={BACK_LABEL[back] ?? 'Back'} />
      <div className="px-6 pt-2">
        <PlanLock reason={feature} />
      </div>
    </div>
  );
};

export default PlanGate;
