import React, { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useAuth } from '../../context/AuthContext';
import { cleanUpi, type HubGroup } from '../../services/hub';
import { LIMITS, yourUpi } from '../../services/hubStore';
import { appLinkFor, joinGroup, peekInvite, type InvitePeek } from '../../services/hubInvites';
import { PLAY_LISTING_PUBLIC, PLAY_STORE_URL } from '../../utils/site';
import { done, tick } from '../../utils/haptics';
import { Avatar, Label, Sheet, fieldClass, primaryButton, secondaryButton } from './common';
import { defaultYourName } from './NewGroupSheet';

const NOT_LISTED = '';

/**
 * An invite someone opened: what it's for, and joining. In a group, the
 * person says which of the friends not yet joined they are, or joins with
 * their own name; a pair has its one place. They can add their UPI ID so
 * the others can pay them back by UPI.
 */
const JoinSheet: React.FC<{
  code: string;
  uid: string;
  groups: HubGroup[];
  onClose: () => void;
  onJoined: (groupId: string) => void;
}> = ({ code, uid, groups, onClose, onJoined }) => {
  const { user } = useAuth();
  const [peek, setPeek] = useState<InvitePeek | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [name, setName] = useState(() => defaultYourName(groups, uid, user?.displayName));
  const [upiText, setUpiText] = useState(() => yourUpi(groups, uid) ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    peekInvite(code).then(r => {
      if (!live) return;
      if (!r.ok) { setFailed(r.message); return; }
      setPeek(r);
      setChoice(r.suggested ?? (r.placeholders.length === 0 ? NOT_LISTED : null));
    });
    return () => { live = false; };
  }, [code]);

  // On an Android phone's browser: the same invite in the app.
  const appLink = useMemo(() => {
    if (Capacitor.isNativePlatform() || !/android/i.test(navigator.userAgent)) return null;
    const back = `${window.location.origin}${import.meta.env.BASE_URL}join/${code}`;
    return appLinkFor(code, PLAY_LISTING_PUBLIC ? PLAY_STORE_URL : back);
  }, [code]);

  const upi = upiText.trim() ? cleanUpi(upiText) : null;
  const upiBad = upiText.trim() !== '' && !upi;
  const pair = peek?.kind === 'pair';
  const asNew = !pair && !peek?.returning && choice === NOT_LISTED;
  const ready = !!peek && !upiBad && (pair || !!peek.returning || (choice !== null && (!asNew || name.trim().length > 0)));

  const join = async () => {
    if (!peek || !ready) return;
    setBusy(true);
    setError(null);
    const r = await joinGroup(code, {
      ...(pair || peek.returning ? {} : asNew ? { name: name.trim() } : { memberId: choice ?? undefined }),
      ...(upi ? { upi } : {}),
    });
    if (!r.ok) { setError(r.message); setBusy(false); return; }
    done();
    onJoined(r.groupId);
  };

  const title = !peek ? 'An invite' : peek.already ? peek.name : pair ? `Split with ${peek.name}` : `Join ${peek.name}`;

  return (
    <Sheet title={title} icon="group_add" onClose={onClose} busy={busy}>
      {!peek && !failed && (
        <div className="py-8 flex flex-col items-center gap-3 text-muted-taupe text-[14px]" role="status">
          <span className="h-8 w-8 rounded-full border-4 border-sage/20 border-t-sage animate-spin" aria-hidden="true" />
          Opening the invite…
        </div>
      )}

      {failed && (
        <div className="space-y-4">
          <p className="text-[15px] text-premium-charcoal" role="alert">{failed}</p>
          <button onClick={onClose} className={secondaryButton}>Close</button>
        </div>
      )}

      {peek?.already && (
        <div className="space-y-4">
          <p className="text-[15px] text-premium-charcoal">You're already in {pair ? 'this' : peek.name}.</p>
          <button onClick={() => onJoined(peek.groupId)} className={primaryButton}>Open it</button>
        </div>
      )}

      {peek && !peek.already && (
        <div className="space-y-5">
          <p className="text-[14px] text-premium-charcoal">
            {peek.returning
              ? <>You left {pair ? 'this' : <strong>{peek.name}</strong>} as {peek.returning}. Join again to see it and add expenses; your past ones are still there.</>
              : pair
                ? <>
                    {peek.invitedBy ?? 'A friend'} wants to keep track of what the two of you split.
                    {peek.placeholders[0] && <> You'll be in it as {peek.placeholders[0].name}; you can change your name later.</>}
                  </>
                : <>{peek.invitedBy ?? 'A friend'} invited you. {peek.people} {peek.people === 1 ? 'person' : 'people'} so far.</>}
          </p>

          {!pair && !peek.returning && (
            <div role="radiogroup" aria-label="Which one are you?">
              <Label>{peek.placeholders.length ? 'Which one are you?' : 'Your name'}</Label>
              {peek.placeholders.length > 0 && (
                <ul className="bg-zen-bg rounded-2xl divide-y divide-black/[0.04] mb-2">
                  {peek.placeholders.map(p => (
                    <li key={p.id}>
                      <button
                        role="radio"
                        aria-checked={choice === p.id}
                        onClick={() => { tick(); setChoice(p.id); }}
                        className="w-full flex items-center gap-3 px-4 py-3 text-left"
                      >
                        <Avatar name={p.name} joined={false} size={32} />
                        <span className="flex-1 font-semibold text-[14px] text-premium-charcoal">I'm {p.name}</span>
                        <span className={`material-symbols-outlined text-[22px] ${choice === p.id ? 'text-sage icon-fill' : 'text-muted-taupe'}`} aria-hidden="true">
                          {choice === p.id ? 'radio_button_checked' : 'radio_button_unchecked'}
                        </span>
                      </button>
                    </li>
                  ))}
                  <li>
                    <button
                      role="radio"
                      aria-checked={choice === NOT_LISTED}
                      onClick={() => { tick(); setChoice(NOT_LISTED); }}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left"
                    >
                      <span className="w-8 h-8 rounded-full bg-white flex items-center justify-center shrink-0" aria-hidden="true">
                        <span className="material-symbols-outlined text-[18px] text-muted-taupe">person_add</span>
                      </span>
                      <span className="flex-1 font-semibold text-[14px] text-premium-charcoal">I'm not on the list</span>
                      <span className={`material-symbols-outlined text-[22px] ${choice === NOT_LISTED ? 'text-sage icon-fill' : 'text-muted-taupe'}`} aria-hidden="true">
                        {choice === NOT_LISTED ? 'radio_button_checked' : 'radio_button_unchecked'}
                      </span>
                    </button>
                  </li>
                </ul>
              )}
              {asNew && (
                <input
                  value={name}
                  onChange={e => setName(e.target.value)}
                  maxLength={LIMITS.memberName}
                  placeholder="Your name, as they'll see it"
                  aria-label="Your name, as they'll see it"
                  className={fieldClass}
                />
              )}
            </div>
          )}

          <div>
            <Label htmlFor="hub-join-upi">Your UPI ID (optional)</Label>
            <input
              id="hub-join-upi"
              value={upiText}
              onChange={e => setUpiText(e.target.value)}
              placeholder="yourname@okbank"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              inputMode="email"
              className={fieldClass}
              aria-invalid={upiBad}
            />
            <p className={`mt-1.5 text-[12px] ${upiBad ? 'text-rose font-semibold' : 'text-muted-taupe'}`}>
              {upiBad ? "That doesn't look like a UPI ID (name@bank)." : 'So the others can pay you back by UPI. Only people in this group see it.'}
            </p>
          </div>

          {error && <p className="text-[13px] text-rose font-semibold" role="alert">{error}</p>}
          <button onClick={join} disabled={!ready || busy} className={primaryButton}>
            {busy ? 'Joining…' : peek.returning ? 'Join again' : pair ? 'Join' : `Join ${peek.name}`}
          </button>
          <p className="text-[12px] text-muted-taupe text-center">
            Your name{upi ? ' and UPI ID' : ''} {upi ? 'are' : 'is'} shown to the people in {pair ? 'it' : 'this group'} only.
          </p>
        </div>
      )}

      {appLink && (
        <a href={appLink} className="mt-4 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-sage">
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">open_in_new</span>
          Open in the Wall·ette app
        </a>
      )}
    </Sheet>
  );
};

export default JoinSheet;
