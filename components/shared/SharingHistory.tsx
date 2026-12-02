import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/firebase';
import { LEVEL_NAMES, listenShareLog, type ShareLogEntry } from '../../services/shareStore';
import { log as logger } from '../../utils/log';
import { Sheet } from '../hub/common';

const ICON: Record<ShareLogEntry['event'], string> = {
  created: 'share_reviews', changed: 'tune', opened: 'visibility', stopped: 'link_off', left: 'logout', ended: 'event_busy',
};

function headline(e: ShareLogEntry): string {
  const who = e.viewerName ?? e.label;
  switch (e.event) {
    case 'created': return `You shared with ${e.label}`;
    case 'changed': return `You changed what ${who} sees`;
    case 'opened': return `${e.viewerName ?? 'They'} opened the link (${e.label})`;
    case 'stopped': return `You stopped sharing with ${who}`;
    case 'left': return `${who} stopped seeing it`;
    case 'ended': return `Sharing with ${who} ended`;
    default: return 'Sharing';
  }
}

const when = (at: string): string => {
  const d = new Date(at);
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
};

/**
 * Account and security → Sharing history (docs: "Plan Shared, profiles and
 * money terms" §3): the owner's record of what they shared, with whom, each
 * change and who ended it. The server writes it (functions/src/index.ts);
 * nobody can edit it, so it stands as the record of what was agreed.
 */
export const SharingHistorySheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { user } = useAuth();
  const [entries, setEntries] = useState<ShareLogEntry[] | null>(null);
  const [error, setError] = useState(false);
  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!uid) return;
    return listenShareLog(db, uid, setEntries, e => {
      logger.warn('Sharing history:', (e as { code?: string }).code || e.message);
      setError(true);
    });
  }, [uid]);

  return (
    <Sheet title="Sharing history" icon="history" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-[13px] text-muted-taupe">What you shared, with whom, and every change: kept by Wall·ette, and nobody can edit it.</p>
        {error && <p role="alert" className="text-[14px] text-premium-charcoal">Can't reach your history just now. Check your connection.</p>}
        {!error && !entries && <p className="text-[14px] text-muted-taupe" aria-live="polite">Getting your history…</p>}
        {entries && entries.length === 0 && <p className="text-[14px] text-premium-charcoal">You haven't shared anything yet. Home → Shared is where you start.</p>}
        {entries && entries.length > 0 && (
          <ol className="space-y-2">
            {entries.map(e => (
              <li key={e.id} className="rounded-2xl border border-black/[0.06] bg-zen-bg px-4 py-3 flex items-start gap-3">
                <span className="material-symbols-outlined text-sage text-[20px] mt-0.5" aria-hidden="true">{ICON[e.event] ?? 'history'}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-premium-charcoal">{headline(e)}</p>
                  <p className="text-[12px] text-muted-taupe">{when(e.at)}</p>
                  {e.changes && e.changes.length > 0 ? (
                    <ul className="mt-1 text-[12px] text-premium-charcoal space-y-0.5">
                      {e.changes.map(c => <li key={c}>{c}</li>)}
                    </ul>
                  ) : (
                    <p className="text-[12px] text-premium-charcoal mt-1">
                      {LEVEL_NAMES[e.level] ?? e.level}{e.notes ? ' with notes' : ''} · {e.accounts} · {e.period} · {e.until.startsWith('Until') ? e.until : `Until ${e.until}`}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Sheet>
  );
};
