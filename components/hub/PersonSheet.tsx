import React from 'react';
import { groupTitle, type Counterpart } from '../../services/hub';
import type { HubState } from '../../services/hubStore';
import { tick } from '../../utils/haptics';
import { Sheet, money } from './common';

/** Your balance with one person, group by group. */
const PersonSheet: React.FC<{
  person: Counterpart;
  hub: HubState;
  uid: string;
  onClose: () => void;
  onOpenGroup: (groupId: string) => void;
}> = ({ person, hub, uid, onClose, onOpenGroup }) => (
  <Sheet title={person.name} icon="person" onClose={onClose}>
    <p className={`font-display font-bold text-[26px] tabular-nums ${person.net > 0 ? 'text-sage' : 'text-rose'}`}>
      {person.net > 0 ? `Owes you ${money(person.net)}` : `You owe ${money(person.net)}`}
    </p>
    <p className="text-[13px] text-muted-taupe mb-4">
      {person.groups.length === 1 ? 'From one group: settle up there.' : `From ${person.groups.length} groups: settle up in each.`}
    </p>
    <ul className="divide-y divide-black/[0.04] bg-zen-bg rounded-2xl">
      {person.groups.map(g => {
        const group = hub.groups.find(x => x.group.id === g.groupId)?.group;
        if (!group) return null;
        return (
          <li key={g.groupId}>
            <button onClick={() => { tick(); onOpenGroup(g.groupId); }} className="w-full flex items-center gap-3 px-4 py-3.5 text-left">
              <span className="flex-1 min-w-0 font-semibold text-[14px] text-premium-charcoal truncate">{groupTitle(group, uid)}</span>
              <span className={`text-[13px] font-semibold tabular-nums ${g.net > 0 ? 'text-sage' : 'text-rose'}`}>
                {g.net > 0 ? `owes you ${money(g.net)}` : `you owe ${money(g.net)}`}
              </span>
              <span className="material-symbols-outlined text-muted-taupe text-[20px]" aria-hidden="true">chevron_right</span>
            </button>
          </li>
        );
      })}
    </ul>
  </Sheet>
);

export default PersonSheet;
