import React, { useEffect, useState } from 'react';
import { AppScreen } from '../../types';
import { askTerms, useNotices } from '../../services/notices';
import { primaryButton } from '../hub/common';
import Garden from '../ui/Garden';
import PageHeader from '../ui/PageHeader';
import { Card } from '../ui/Paper';

/**
 * Adding an entry and importing, in App.tsx, wait for new terms to be
 * accepted (services/notices.ts): the question opens over the page, and the
 * page follows the answer. One already open stays, so nothing typed is lost.
 */
const AfterTerms: React.FC<{
  title: string;
  onNavigate: (screen: AppScreen) => void;
  children: React.ReactNode;
}> = ({ title, onNavigate, children }) => {
  const { mustAgree } = useNotices();
  const [waits, setWaits] = useState(mustAgree);
  useEffect(() => { if (waits) askTerms(); }, []);
  useEffect(() => { if (!mustAgree) setWaits(false); }, [mustAgree]);
  if (!waits) return <>{children}</>;
  return (
    <div className="relative flex min-h-page w-full flex-col max-w-[430px] md:max-w-2xl lg:max-w-3xl mx-auto pb-32 lg:pb-12 bg-zen-bg">
      <Garden />
      <PageHeader title={title} onBack={() => onNavigate(AppScreen.DASHBOARD)} backLabel="Back to Home" />
      <div className="px-6 pt-2">
        <Card>
          <h3 className="text-[15px] font-display font-semibold text-premium-charcoal">Our terms have changed</h3>
          <p className="text-[13px] text-muted-taupe leading-relaxed mt-1 mb-4">
            Read them and agree to go on. Until then you can still see, export and delete everything.
          </p>
          <button onClick={() => { askTerms(); }} className={primaryButton}>Read the new terms</button>
        </Card>
      </div>
    </div>
  );
};

export default AfterTerms;
