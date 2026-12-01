import { useState } from 'react';
import type { HubGroup, MemberId } from '../../services/hub';
import { inviteMessage, makeInvite, shareInvite, turnOffInvites } from '../../services/hubInvites';
import { done } from '../../utils/haptics';

export interface InviteNote { text: string; tone: 'ok' | 'error' }

/**
 * Sending a group's invite link, for one friend who hasn't joined or for
 * anyone, from the person's own phone (the share sheet, or a copy to
 * paste); and turning the links off.
 */
export function useInvite(group: HubGroup) {
  /** What's being sent: a member's id, 'group', or 'off'. */
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<InviteNote | null>(null);

  const send = async (memberId?: MemberId | null) => {
    setBusy(memberId ?? 'group');
    setNote(null);
    const r = await makeInvite(group.id, memberId ?? null);
    if (!r.ok) { setNote({ text: r.message, tone: 'error' }); setBusy(null); return; }
    const friend = memberId ? group.members[memberId]?.name ?? null : null;
    const how = await shareInvite(inviteMessage({ link: r.link, group: group.name, kind: group.kind, friend }));
    setBusy(null);
    if (how === 'shared') done();
    else if (how === 'copied') setNote({ text: `Link copied: paste it in a message to ${friend ?? 'your friends'}.`, tone: 'ok' });
    else if (how === 'failed') setNote({ text: `Couldn't open sharing. Send this link yourself: ${r.link}`, tone: 'ok' });
  };

  const turnOff = async () => {
    setBusy('off');
    setNote(null);
    const r = await turnOffInvites(group.id);
    setBusy(null);
    setNote(r.ok
      ? { text: r.revoked ? 'Invite links turned off: the ones you sent no longer work.' : 'There were no invite links to turn off.', tone: 'ok' }
      : { text: r.message, tone: 'error' });
  };

  return { send, turnOff, busy, note };
}
