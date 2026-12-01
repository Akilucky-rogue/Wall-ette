import React, { useState } from 'react';
import { SPLIT_NAME } from '../../utils/platform';
import { useAuth } from '../../context/AuthContext';
import type { Transaction } from '../../types';
import { groupTitle, memberOf } from '../../services/hub';
import { tick } from '../../utils/haptics';
import { Avatar, Sheet, secondaryButton } from './common';
import { useHub } from './useHub';
import ExpenseForm from './ExpenseForm';

/**
 * "Split this" from the Vault: pick the group (or person) to split a payment
 * with, then the expense form starts from the payment. Saved, the payment
 * counts only your share as spending; the rest is owed to you.
 */
const SplitEntrySheet: React.FC<{
  entry: Transaction;
  onClose: () => void;
  /** Saved: the group's name, for the message. */
  onSplit: (where: string) => void;
  /** No groups yet: make one in Hub. */
  onOpenHub: () => void;
}> = ({ entry, onClose, onSplit, onOpenHub }) => {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const hub = useHub(uid);
  const [picked, setPicked] = useState<string | null>(null);
  const groups = hub.groups.filter(g => memberOf(g.group, uid));
  const chosen = picked ? groups.find(g => g.group.id === picked) ?? null : null;

  if (chosen) {
    return (
      <ExpenseForm
        uid={uid}
        state={chosen}
        entry={entry}
        onClose={() => setPicked(null)}
        onSaved={() => onSplit(groupTitle(chosen.group, uid))}
      />
    );
  }

  return (
    <Sheet title="Split with friends" icon="call_split" onClose={onClose}>
      <p className="text-[13px] text-muted-taupe mb-4">
        Who did you pay for? Your share counts as your spending, and what the others owe you shows in {SPLIT_NAME}.
      </p>
      {hub.loading && groups.length === 0 ? (
        <div className="py-6 flex justify-center" role="status" aria-label="Loading your groups">
          <span className="h-7 w-7 rounded-full border-4 border-sage/20 border-t-sage animate-spin" aria-hidden="true" />
        </div>
      ) : groups.length === 0 ? (
        <div className="space-y-3">
          <p className="text-[14px] text-premium-charcoal">You have no groups yet. Make one in {SPLIT_NAME} (a trip, a flat, or just one friend), then split this from here.</p>
          <button onClick={() => { tick(); onOpenHub(); }} className={secondaryButton}>
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">groups</span>
            Open {SPLIT_NAME}
          </button>
        </div>
      ) : (
        <ul className="bg-zen-bg rounded-2xl divide-y divide-black/[0.04]">
          {groups.map(({ group }) => (
            <li key={group.id}>
              <button onClick={() => { tick(); setPicked(group.id); }} className="w-full flex items-center gap-3 px-4 py-3.5 text-left">
                {group.kind === 'pair'
                  ? <Avatar name={groupTitle(group, uid)} size={34} />
                  : (
                    <span className="w-[34px] h-[34px] rounded-full bg-sage-light flex items-center justify-center shrink-0" aria-hidden="true">
                      <span className="material-symbols-outlined text-sage text-[18px]">groups</span>
                    </span>
                  )}
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold text-[14px] text-premium-charcoal truncate">{groupTitle(group, uid)}</span>
                  <span className="block text-[12px] text-muted-taupe">
                    {group.kind === 'pair' ? 'Just the two of you' : `${Object.values(group.members).filter(m => !m.left).length} people`}
                  </span>
                </span>
                <span className="material-symbols-outlined text-muted-taupe text-[20px]" aria-hidden="true">chevron_right</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
};

export default SplitEntrySheet;
