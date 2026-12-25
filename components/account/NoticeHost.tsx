import React, { Suspense } from 'react';
import { AppScreen } from '../../types';
import { closeNotice, useNotices } from '../../services/notices';
import { ErrorBoundary } from '../app/ErrorBoundary';
import { SheetFailed } from '../app/Failed';
import { lazyScreen } from '../app/lazyScreen';

const PlansNoticeSheet = lazyScreen(() => import('./NoticeSheets').then(m => ({ default: m.PlansNoticeSheet })));
const NewTermsSheet = lazyScreen(() => import('./NoticeSheets').then(m => ({ default: m.NewTermsSheet })));
const MessageSheet = lazyScreen(() => import('./NoticeSheets').then(m => ({ default: m.MessageSheet })));

/** A message from Wall·ette, the notice that paid plans are about to start, or new terms to accept, above every screen while open (services/notices.ts). */
const NoticeHost: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const { open } = useNotices();
  if (!open) return null;
  return (
    <ErrorBoundary where="notice" fallback={retry => <SheetFailed title="A notice didn’t open" onRetry={retry} onClose={() => closeNotice(false)} />}>
      <Suspense fallback={null}>
        {open === 'message' ? <MessageSheet /> : open === 'terms' ? <NewTermsSheet /> : <PlansNoticeSheet onNavigate={onNavigate} />}
      </Suspense>
    </ErrorBoundary>
  );
};

export default NoticeHost;
