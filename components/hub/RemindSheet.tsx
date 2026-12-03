import React, { useState } from 'react';
import { db } from '../../services/firebase';
import { reminderMessage, type HubNudge, type MemberId } from '../../services/hub';
import { sendNudge, yourUpi, type HubGroupState } from '../../services/hubStore';
import { shareInvite } from '../../services/hubInvites';
import { skipLockOnce } from '../../utils/externalFlow';
import { done, tick } from '../../utils/haptics';
import { Avatar, Sheet, money, onDay, primaryButton, secondaryButton, writeError, written } from './common';
import { localDay } from '../../utils/dates';

/**
 * Reminding someone who owes you (3 Dec 2026 review): a message from your
 * own phone, on WhatsApp or any app, with the amount and your UPI ID; and,
 * when they use Wall·ette, a reminder they see in Splitz and the bell.
 */
const RemindSheet: React.FC<{
  uid: string;
  state: HubGroupState;
  me: MemberId;
  friend: MemberId;
  /** What they owe you now, in paise. */
  amount: number;
  /** The reminder you last sent them in this group, if any. */
  last?: HubNudge;
  onClose: () => void;
}> = ({ uid, state, me, friend, amount, last, onClose }) => {
  const { group } = state;
  const member = group.members[friend];
  const name = member?.name ?? 'your friend';
  const upi = group.members[me]?.upi ?? yourUpi([group], uid);
  const text = reminderMessage({ friend: name, amount, group: group.name, kind: group.kind, upi });
  const [busy, setBusy] = useState<null | 'app' | 'whatsapp' | 'share'>(null);
  const [note, setNote] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [sent, setSent] = useState(false);
  const joined = !!member?.uid;

  const inApp = async () => {
    tick();
    setBusy('app');
    setNote(null);
    try {
      await written(sendNudge(db, group.id, me, friend, amount));
      done();
      setSent(true);
      setNote({ text: `${name} will see it in Splitz and in the bell next time they open Wall·ette.`, tone: 'ok' });
    } catch (e) {
      setNote({ text: writeError(e), tone: 'error' });
    }
    setBusy(null);
  };

  const whatsapp = () => {
    tick();
    // Opens WhatsApp (the app, or WhatsApp Web) with the message ready; you pick the chat.
    skipLockOnce();
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    if (joined) void sendNudge(db, group.id, me, friend, amount).catch(() => { /* the message went anyway */ });
  };

  const share = async () => {
    tick();
    setBusy('share');
    const how = await shareInvite(text);
    setBusy(null);
    if (how === 'copied') setNote({ text: 'Message copied: paste it in a chat with them.', tone: 'ok' });
    else if (how === 'failed') setNote({ text: "Couldn't open sharing. Copy the message above yourself.", tone: 'error' });
    else if (how === 'shared' && joined) void sendNudge(db, group.id, me, friend, amount).catch(() => {});
  };

  return (
    <Sheet title={`Remind ${name}`} icon="notifications_active" onClose={onClose} busy={busy === 'app'}>
      <div className="flex items-center gap-3">
        <Avatar name={name} joined={joined} size={44} />
        <div className="min-w-0">
          <p className="font-display font-bold text-[24px] text-sage tabular-nums leading-tight">{money(amount)}</p>
          <p className="text-[13px] text-muted-taupe truncate">{name} owes you in {group.kind === 'pair' ? 'what you split' : group.name}</p>
        </div>
      </div>

      <div className="mt-4 bg-zen-bg rounded-2xl px-4 py-3 text-[14px] text-premium-charcoal leading-relaxed" aria-label="The message">
        {text}
      </div>
      {!upi && <p className="mt-2 text-[12px] text-muted-taupe">Add your UPI ID under Settings on Splitz's front page, and the message says where to pay you.</p>}
      {last && <p className="mt-2 text-[12px] text-muted-taupe">You last reminded {name} {onDay(localDay(new Date(last.at)))}.</p>}

      <div className="mt-5 space-y-2.5">
        <button onClick={whatsapp} className={primaryButton}>
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">chat</span>
          Send on WhatsApp
        </button>
        <button onClick={share} disabled={busy !== null} className={secondaryButton}>
          <span className="material-symbols-outlined text-[20px] text-sage" aria-hidden="true">ios_share</span>
          {busy === 'share' ? 'Opening…' : 'Send another way'}
        </button>
        {joined && (
          <button onClick={inApp} disabled={busy !== null || sent} className={secondaryButton}>
            <span className="material-symbols-outlined text-[20px] text-sage" aria-hidden="true">{sent ? 'check_circle' : 'notifications'}</span>
            {sent ? 'Reminded in Wall·ette' : busy === 'app' ? 'Sending…' : 'Remind them in Wall·ette only'}
          </button>
        )}
      </div>
      {joined && !sent && (
        <p className="mt-2 text-[12px] text-muted-taupe">{name} uses Wall·ette, so a reminder there goes with the message too.</p>
      )}
      {note && <p className={`mt-3 text-[13px] font-semibold ${note.tone === 'error' ? 'text-rose' : 'text-sage'}`} role="status">{note.text}</p>}
    </Sheet>
  );
};

export default RemindSheet;
