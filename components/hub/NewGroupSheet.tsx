import React, { useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/firebase';
import { memberOf, type HubGroup } from '../../services/hub';
import { createGroup, LIMITS, yourUpi } from '../../services/hubStore';
import { done, tick } from '../../utils/haptics';
import { Label, Sheet, fieldClass, primaryButton, writeError, written } from './common';

/** The name you went by in your last group, else your account's first name. */
export function defaultYourName(groups: readonly HubGroup[], uid: string, displayName: string | null | undefined): string {
  for (const g of groups) {
    const me = memberOf(g, uid);
    if (me) return g.members[me].name;
  }
  return (displayName ?? '').trim().split(/\s+/)[0] ?? '';
}

/**
 * A new group (a trip, a flat) or a person (a group of two). Friends are
 * added by name only: they see it in their own Wall·ette once they open an
 * invite link from you.
 */
const NewGroupSheet: React.FC<{
  uid: string;
  kind: 'group' | 'pair';
  groups: HubGroup[];
  onClose: () => void;
  onCreated: (groupId: string) => void;
}> = ({ uid, kind, groups, onClose, onCreated }) => {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [yourName, setYourName] = useState(() => defaultYourName(groups, uid, user?.displayName));
  const [friends, setFriends] = useState<string[]>(['', '']);
  const [friend, setFriend] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upi = useMemo(() => yourUpi(groups, uid), [groups, uid]);

  const names = kind === 'pair' ? [friend.trim()].filter(Boolean) : friends.map(f => f.trim()).filter(Boolean);
  const groupName = kind === 'pair' ? friend.trim() : name.trim();
  const valid = groupName.length > 0 && yourName.trim().length > 0 && names.length > 0 && names.length < LIMITS.members;

  const create = async () => {
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      const made = createGroup(db, uid, { name: groupName, kind, yourName, yourUpi: upi ?? undefined, friends: names });
      await written(made.saved);
      done();
      onCreated(made.id);
    } catch (e) {
      setError(writeError(e));
      setBusy(false);
    }
  };

  return (
    <Sheet title={kind === 'pair' ? 'Add a person' : 'New group'} icon={kind === 'pair' ? 'person_add' : 'group_add'} onClose={onClose} busy={busy}>
      <div className="space-y-4">
        {kind === 'group' ? (
          <>
            <div>
              <Label htmlFor="hub-group-name">Group name</Label>
              <input id="hub-group-name" value={name} onChange={e => setName(e.target.value)} maxLength={LIMITS.groupName} placeholder="Goa trip, Flat 4B…" className={fieldClass} autoFocus />
            </div>
            <div>
              <Label>Friends</Label>
              <div className="space-y-2">
                {friends.map((f, i) => (
                  <input
                    key={i}
                    value={f}
                    onChange={e => setFriends(list => list.map((x, j) => (j === i ? e.target.value : x)))}
                    maxLength={LIMITS.memberName}
                    placeholder={`Friend ${i + 1}'s name`}
                    aria-label={`Friend ${i + 1}'s name`}
                    className={fieldClass}
                  />
                ))}
              </div>
              {friends.length < LIMITS.members - 1 && (
                <button onClick={() => { tick(); setFriends(l => [...l, '']); }} className="mt-2 text-[13px] font-semibold text-sage flex items-center gap-1">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add</span>
                  Another friend
                </button>
              )}
            </div>
          </>
        ) : (
          <div>
            <Label htmlFor="hub-friend">Their name</Label>
            <input id="hub-friend" value={friend} onChange={e => setFriend(e.target.value)} maxLength={LIMITS.memberName} placeholder="Ravi" className={fieldClass} autoFocus />
          </div>
        )}
        <div>
          <Label htmlFor="hub-your-name">Your name, as they'll see it</Label>
          <input id="hub-your-name" value={yourName} onChange={e => setYourName(e.target.value)} maxLength={LIMITS.memberName} className={fieldClass} />
        </div>
        <p className="text-[12px] text-muted-taupe">
          Friends are added by name: Wall·ette never reads your contacts. Send them an invite link from the group to let them see it and add expenses too.
        </p>
        {error && <p className="text-[13px] text-rose font-semibold" role="alert">{error}</p>}
        <button onClick={create} disabled={!valid || busy} className={primaryButton}>
          {busy ? 'Creating…' : kind === 'pair' ? `Add ${friend.trim() || 'them'}` : 'Create group'}
        </button>
      </div>
    </Sheet>
  );
};

export default NewGroupSheet;
