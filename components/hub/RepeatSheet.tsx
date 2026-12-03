import React, { useState } from 'react';
import { db } from '../../services/firebase';
import { memberOf, ordinalDay, repeatDate, type HubRepeat } from '../../services/hub';
import { stopRepeat, type HubGroupState } from '../../services/hubStore';
import { dayText } from '../../services/hubSummary';
import { removed, tick } from '../../utils/haptics';
import { Avatar, Sheet, money, primaryButton, secondaryButton, who, writeError } from './common';

/**
 * A cost the group shares every month (3 Dec 2026 review): what, how much,
 * on which day, who pays it and each person's share; change it, or stop it
 * (the months already added stay).
 */
const RepeatSheet: React.FC<{
  uid: string;
  state: HubGroupState;
  repeat: HubRepeat;
  onEdit: () => void;
  onClose: () => void;
}> = ({ uid, state, repeat, onEdit, onClose }) => {
  const { group } = state;
  const me = memberOf(group, uid);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shares = Object.entries(repeat.owed).sort((a, b) => b[1] - a[1]);
  const added = state.items.filter(i => i.repeat === repeat.id && !i.deleted).length;

  const stop = async () => {
    setBusy(true);
    setError(null);
    try {
      await stopRepeat(db, group.id, repeat);
      removed();
      onClose();
    } catch (e) {
      setError(writeError(e));
      setBusy(false);
    }
  };

  return (
    <Sheet title={repeat.title} icon="event_repeat" onClose={onClose} busy={busy}>
      <p className="font-display font-bold text-[26px] text-premium-charcoal tabular-nums leading-tight">{money(repeat.amount)}</p>
      <p className="text-[13px] text-muted-taupe">
        On the {ordinalDay(repeat.day)} of every month · {who(group, repeat.paidBy, me)} {repeat.paidBy === me ? 'pay' : 'pays'}
      </p>
      <p className="text-[13px] text-premium-charcoal mt-2">
        Next added on <b>{dayText(repeatDate(repeat.next, repeat.day))}</b>{added ? ` · ${added} ${added === 1 ? 'month' : 'months'} added so far` : ''}
      </p>

      <ul className="mt-4 divide-y divide-black/[0.04] bg-zen-bg rounded-2xl">
        {shares.map(([id, v]) => (
          <li key={id} className="flex items-center gap-3 px-4 py-2.5">
            <Avatar name={group.members[id]?.name ?? '?'} joined={!!group.members[id]?.uid} size={28} />
            <span className="flex-1 min-w-0 text-[14px] text-premium-charcoal truncate">{who(group, id, me)}</span>
            <span className="text-[13px] font-semibold tabular-nums text-premium-charcoal">{money(v)}</span>
          </li>
        ))}
      </ul>

      {error && <p className="mt-3 text-[13px] text-rose font-semibold" role="alert">{error}</p>}

      <div className="mt-5 space-y-2.5">
        {!confirming ? (
          <>
            <button onClick={() => { tick(); onEdit(); }} className={primaryButton}>
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">edit</span>
              Change it
            </button>
            <button onClick={() => { tick(); setConfirming(true); }} className={`${secondaryButton} !text-rose`}>
              Stop repeating
            </button>
          </>
        ) : (
          <>
            <p className="text-[14px] text-premium-charcoal">
              Stop adding {repeat.title} every month? The {added === 1 ? 'month' : 'months'} already added stay in the group.
            </p>
            <button onClick={stop} disabled={busy} className={`${primaryButton} !bg-rose`}>
              {busy ? 'Stopping…' : 'Stop repeating'}
            </button>
            <button onClick={() => setConfirming(false)} disabled={busy} className={secondaryButton}>Keep it</button>
          </>
        )}
      </div>
    </Sheet>
  );
};

export default RepeatSheet;
