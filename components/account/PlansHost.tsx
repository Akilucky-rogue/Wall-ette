import React, { Suspense } from 'react';
import { closePlans, usePlansOpen } from '../../services/planSheet';
import { ErrorBoundary } from '../app/ErrorBoundary';
import { SheetFailed } from '../app/Failed';
import { lazyScreen } from '../app/lazyScreen';

const PlansSheet = lazyScreen(() => import('./PlansSheet'));

/** The plans sheet, above every screen, while open (services/planSheet.ts). */
const PlansHost: React.FC = () => {
  const open = usePlansOpen();
  if (!open) return null;
  return (
    <ErrorBoundary where="plans sheet" fallback={retry => <SheetFailed title="Plans didn’t open" onRetry={retry} onClose={closePlans} />}>
      <Suspense fallback={null}>
        <PlansSheet reason={open.reason} />
      </Suspense>
    </ErrorBoundary>
  );
};

export default PlansHost;
