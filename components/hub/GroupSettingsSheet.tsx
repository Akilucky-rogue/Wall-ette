import React, { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../../services/firebase';
import { groupNets, memberOf, memberOrder, type MemberId } from '../../services/hub';
import {
  addPeople, deleteGroup, leaveGroup, LIMITS, renameGroup, renameMember, setMemberLeft, setSimplify,
  type HubGroupState,
} from '../../services/hubStore';
import { done, removed, tick } from '../../utils/haptics';
import { useInvite } from './useInvite';
import { Avatar, Label, Sheet, fieldClass, money, useSplitGate, primaryButton, secondaryButton, writeError, written } from './common';

/**
 * A group's people and settings: its name, Simplify, who's in it (rename or
 * remove a friend who hasn't joined, add more), and leaving or deleting it.
 */
const GroupSettingsSheet: React.FC<{
  uid: string;
  state: HubGroupState;
  allGroups: HubGroupState[];
  /** Open at "Add someone", with its field ready to type in. */
  startAt?: 'add';
  onClose: () => void;
  /** You left or deleted the group: it's gone from your Hub. */
  onGone: () => void;
}> = ({ uid, state, allGroups, startAt, onClose, onGone }) => {
  const { group, items } = state;
  const pair = group.kind === 'pair';
  const me = memberOf(group, uid);
  const nets = useMemo(() => groupNets(group, items), [group, items]);
  const yours = me ? nets[me] ?? 0 : 0;
  // Nobody else has joined: deleting it takes nothing from anyone.
  const sole = group.memberUids.length === 1 && group.memberUids[0] === uid;
  const ids = memberOrder(group);
  const active = ids.filter(id => !group.members[id].left);
  const gone = ids.filter(id => group.members[id].left);

  const [name, setName] = useState(group.name);
  const [editing, setEditing] = useState<{ id: MemberId; name: string } | null>(null);
  const [adding, setAdding] = useState('');
  // Who was just added, so it's clear it worked while the list is out of view.
  const [added, setAdded] = useState<string | null>(null);
  const addField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (startAt !== 'add') return;
    const field = addField.current;
    field?.scrollIntoView({ block: 'center' });
    field?.focus();
  }, [startAt]);
  const [confirm, setConfirm] = useState<null | 'leave' | 'delete'>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invites = useInvite(group);
  // Adding people is setting up a split: Essential and Plus.
  const { gate } = useSplitGate();

  // People from your other groups, by name, to add here in a tap.
  const known = useMemo(() => {
    const here = new Set(active.map(id => group.members[id].name.trim().toLowerCase()));
    const names = new Map<string, string>();
    for (const g of allGroups) {
      if (g.group.id === group.id) continue;
      for (const m of Object.values(g.group.members)) {
        const key = m.name.trim().toLowerCase();
        if (m.uid === uid || m.left || !key || here.has(key)) continue;
        if (!names.has(key)) names.set(key, m.name.trim());
      }
    }
    return [...names.values()].slice(0, 8);
  }, [allGroups, group, active, uid]);

  const run = async (write: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await written(write());
      after?.();
    } catch (e) {
      setError(writeError(e));
    } finally {
      setBusy(false);
    }
  };

  const saveName = () => {
    const next = name.trim();
    if (!next || next === group.name) return;
    run(() => renameGroup(db, group.id, next), done);
  };

  const saveMember = () => {
    if (!editing) return;
    const next = editing.name.trim();
    if (!next || next === group.members[editing.id]?.name) { setEditing(null); return; }
    run(() => renameMember(db, group.id, editing.id, next), () => { done(); setEditing(null); });
  };

  const add = (names: string[]) => {
    const list = names.map(n => n.trim()).filter(Boolean);
    if (list.length === 0 || active.length + list.length > LIMITS.members) return;
    setAdded(null);
    gate(() => run(() => addPeople(db, uid, group.id, list), () => {
      done();
      setAdding('');
      setAdded(list.join(', '));
      // Ready for the next name.
      addField.current?.focus();
    }))();
  };

  const leave = () => run(() => leaveGroup(db, uid, group), () => { removed(); onGone(); });
  const remove = () => run(() => deleteGroup(db, uid, group), () => { removed(); onGone(); });

  // Who can be renamed here: you, and friends who haven't joined yet.
  const canRename = (id: MemberId) => id === me || !group.members[id].uid;

  return (
    <Sheet title={pair ? 'People and settings' : 'Members and settings'} icon="group" onClose={onClose} busy={busy}>
      <div className="space-y-6">
        {!pair && (
          <div>
            <Label htmlFor="hub-settings-name">Group name</Label>
            <div className="flex gap-2">
              <input
                id="hub-settings-name"
                value={name}
                onChange={e => setName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') saveName(); }}
                maxLength={LIMITS.groupName}
                className={fieldClass}
              />
              {name.trim() && name.trim() !== group.name && (
                <button onClick={saveName} disabled={busy} className="shrink-0 px-4 rounded-2xl bg-sage text-white font-semibold text-[14px] disabled:opacity-50">
                  Save
                </button>
              )}
            </div>
          </div>
        )}

        <div>
          <Label>{pair ? 'The two of you' : `People (${active.length})`}</Label>
          <ul className="bg-zen-bg rounded-2xl divide-y divide-black/[0.04]">
            {active.map(id => {
              const m = group.members[id];
              const net = nets[id] ?? 0;
              const owes = net === 0 ? null
                : id === me ? (net > 0 ? `you're owed ${money(net)}` : `you owe ${money(net)}`)
                : (net > 0 ? `is owed ${money(net)}` : `owes ${money(net)}`);
              if (editing?.id === id) {
                return (
                  <li key={id} className="flex items-center gap-2 px-3 py-2.5">
                    <input
                      value={editing.name}
                      onChange={e => setEditing({ id, name: e.target.value })}
                      onKeyDown={e => { if (e.key === 'Enter') saveMember(); if (e.key === 'Escape') { e.stopPropagation(); setEditing(null); } }}
                      maxLength={LIMITS.memberName}
                      aria-label={`New name for ${m.name}`}
                      className={fieldClass}
                      autoFocus
                    />
                    <button onClick={saveMember} disabled={busy || !editing.name.trim()} className="shrink-0 px-3.5 py-3 rounded-2xl bg-sage text-white font-semibold text-[14px] disabled:opacity-50">
                      Save
                    </button>
                  </li>
                );
              }
              return (
                <li key={id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={m.name} joined={!!m.uid} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-[14px] text-premium-charcoal truncate">
                      {id === me ? `${m.name} (you)` : m.name}
                    </span>
                    <span className="block text-[12px] text-muted-taupe">
                      {id === me ? null : m.uid ? 'Joined' : 'Not joined yet'}
                      {id !== me && owes && ' · '}
                      {owes ? <span className={net > 0 ? 'text-sage' : 'text-rose'}>{owes}</span> : id === me && 'Settled up'}
                    </span>
                  </span>
                  {!m.uid && (
                    <button
                      onClick={() => { tick(); invites.send(id); }}
                      disabled={busy || invites.busy !== null}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-sage hover:bg-white transition-colors disabled:opacity-50"
                      aria-label={`Send ${m.name} an invite`}
                    >
                      {invites.busy === id
                        ? <span className="h-4 w-4 rounded-full border-2 border-sage/20 border-t-sage animate-spin" aria-hidden="true" />
                        : <span className="material-symbols-outlined text-[20px]" aria-hidden="true">send</span>}
                    </button>
                  )}
                  {canRename(id) && (
                    <button
                      onClick={() => { tick(); setEditing({ id, name: m.name }); }}
                      disabled={busy}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-muted-taupe hover:bg-white transition-colors"
                      aria-label={`Rename ${m.name}`}
                    >
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">edit</span>
                    </button>
                  )}
                  {!pair && !m.uid && net === 0 && (
                    <button
                      onClick={() => { tick(); run(() => setMemberLeft(db, group.id, id, true)); }}
                      disabled={busy}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-muted-taupe hover:bg-white transition-colors"
                      aria-label={`Remove ${m.name} from the group`}
                    >
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">person_remove</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {gone.length > 0 && (
            <p className="mt-2 text-[12px] text-muted-taupe">
              No longer in the group: {gone.map(id => group.members[id].name).join(', ')}. Their past expenses still count.
            </p>
          )}
          {!pair && (
            <p className="mt-2 text-[12px] text-muted-taupe">
              Friends who haven't joined are names only: you add their expenses for them. Send one an invite to let them see the group and add expenses too. A friend who hasn't joined can be removed once they're settled up.
            </p>
          )}
          {pair && active.some(id => !group.members[id].uid) && (
            <p className="mt-2 text-[12px] text-muted-taupe">
              Send {active.map(id => group.members[id]).find(m => !m.uid)?.name} an invite to let them see this and add expenses too.
            </p>
          )}
          {pair && (
            <p className="mt-2 text-[12px] text-muted-taupe">
              This is just the two of you. To split with more people, make a group: New group, on Split's home.
            </p>
          )}
        </div>

        {!pair && (
          <div>
            <Label>Invite link</Label>
            <p className="text-[12px] text-muted-taupe mb-2.5">
              Anyone you send it to can join for 14 days, as one of the friends who haven't joined or with their own name.
            </p>
            <div className="flex gap-2">
              <button onClick={() => { tick(); invites.send(null); }} disabled={busy || invites.busy !== null} className={secondaryButton}>
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">link</span>
                {invites.busy === 'group' ? 'Making the link…' : 'Share a link'}
              </button>
              <button onClick={() => { tick(); invites.turnOff(); }} disabled={busy || invites.busy !== null} className={`${secondaryButton} !w-auto px-4 shrink-0`}>
                {invites.busy === 'off' ? 'Turning off…' : 'Turn off links'}
              </button>
            </div>
          </div>
        )}
        {invites.note && (
          <p className={`text-[13px] ${invites.note.tone === 'error' ? 'text-rose font-semibold' : 'text-premium-charcoal'} break-words`} role="status">{invites.note.text}</p>
        )}

        {!pair && active.length < LIMITS.members && (
          <div>
            <Label htmlFor="hub-settings-add">Add someone</Label>
            <div className="flex gap-2">
              <input
                id="hub-settings-add"
                ref={addField}
                value={adding}
                onChange={e => { setAdding(e.target.value); setAdded(null); }}
                onKeyDown={e => { if (e.key === 'Enter') add([adding]); }}
                maxLength={LIMITS.memberName}
                placeholder="Their name"
                enterKeyHint="done"
                autoCapitalize="words"
                className={fieldClass}
              />
              <button onClick={() => add([adding])} disabled={busy || !adding.trim()} className="shrink-0 px-4 rounded-2xl bg-sage text-white font-semibold text-[14px] disabled:opacity-50">
                Add
              </button>
            </div>
            {added && (
              <p className="mt-2 text-[12px] text-sage font-semibold" role="status">
                {added} {added.includes(', ') ? 'are' : 'is'} in the group. Add someone else, or send an invite above.
              </p>
            )}
            {known.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="From your other groups">
                {known.map(n => (
                  <button
                    key={n}
                    onClick={() => { tick(); add([n]); }}
                    disabled={busy}
                    className="px-3 py-1.5 rounded-full bg-white border border-sage-border text-[13px] font-semibold text-premium-charcoal flex items-center gap-1 disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[16px] text-sage" aria-hidden="true">add</span>
                    {n}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {!pair && (
          <label className={`flex items-center gap-4 ${busy ? 'opacity-60' : 'cursor-pointer'}`}>
            <span className="flex-1 min-w-0">
              <span className="block font-semibold text-[14px] text-premium-charcoal">Simplify debts</span>
              <span className="block text-[12px] text-muted-taupe">
                Show the fewest payments that settle the group, instead of who owes whom for each expense. Balances stay the same.
              </span>
            </span>
            <span className="relative inline-flex items-center shrink-0">
              <input
                type="checkbox"
                role="switch"
                className="sr-only peer"
                checked={group.simplify}
                disabled={busy}
                onChange={e => { tick(); const on = e.target.checked; run(() => setSimplify(db, group.id, on)); }}
              />
              <span aria-hidden="true" className="block w-11 h-6 bg-gray-200 rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-sage/40 peer-checked:bg-sage after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border after:border-gray-300 after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full peer-checked:after:border-white" />
            </span>
          </label>
        )}

        {error && <p className="text-[13px] text-rose font-semibold" role="alert">{error}</p>}

        <div className="pt-1 space-y-2.5">
          {confirm === null && (sole ? (
            <button onClick={() => { tick(); setConfirm('delete'); }} disabled={busy} className={`${secondaryButton} !text-rose`}>
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">delete</span>
              {pair ? 'Delete' : 'Delete group'}
            </button>
          ) : (
            <>
              <button onClick={() => { tick(); setConfirm('leave'); }} disabled={busy || yours !== 0} className={`${secondaryButton} !text-rose`}>
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">logout</span>
                {pair ? 'Leave' : 'Leave group'}
              </button>
              {yours !== 0 && (
                <p className="text-[12px] text-muted-taupe text-center">
                  Settle up first: {yours > 0 ? `you're owed ${money(yours)}` : `you owe ${money(yours)}`}.
                </p>
              )}
            </>
          ))}
          {confirm === 'delete' && (
            <div className="bg-rose-light/40 rounded-2xl p-4 space-y-3" role="group" aria-label="Delete this group?">
              <p className="text-[14px] text-premium-charcoal">
                Delete {pair ? 'this' : <strong>{group.name}</strong>}{items.length > 0 ? ` and its ${items.length} ${items.length === 1 ? 'entry' : 'entries'}` : ''}? Nobody else has joined it. This can't be undone.
              </p>
              <div className="flex gap-2">
                <button onClick={() => setConfirm(null)} disabled={busy} className={secondaryButton}>Keep it</button>
                <button onClick={remove} disabled={busy} className={`${primaryButton} !bg-rose`}>{busy ? 'Deleting…' : 'Delete'}</button>
              </div>
            </div>
          )}
          {confirm === 'leave' && (
            <div className="bg-rose-light/40 rounded-2xl p-4 space-y-3" role="group" aria-label="Leave this group?">
              <p className="text-[14px] text-premium-charcoal">
                Leave {pair ? 'this' : <strong>{group.name}</strong>}? It goes from your groups; the others keep it, with your past expenses in it.
              </p>
              <div className="flex gap-2">
                <button onClick={() => setConfirm(null)} disabled={busy} className={secondaryButton}>Stay</button>
                <button onClick={leave} disabled={busy} className={`${primaryButton} !bg-rose`}>{busy ? 'Leaving…' : 'Leave'}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
};

export default GroupSettingsSheet;
