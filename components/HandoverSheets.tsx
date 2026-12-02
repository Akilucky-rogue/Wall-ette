import React, { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { AppScreen } from '../types';
import { useAuth } from '../context/AuthContext';
import { db } from '../services/firebase';
import {
  clearPendingHandover, handoverMessage, LINK_DAYS, listenHandovers, makeHandover, onPendingHandover, peekHandover,
  pendingHandover, shareInvite, stopHandover, takeHandover, type HandoverLink, type HandoverPeek,
} from '../services/handover';
import type { Profile } from '../services/profileTypes';
import { tick } from '../utils/haptics';
import { log } from '../utils/log';
import { fieldClass, Label, primaryButton, secondaryButton, Sheet } from './hub/common';

/**
 * Handing a family member's profile over to their own account (from 1.13.0,
 * services/handover.ts): the person managing it makes and sends a link
 * (HandoverPanel, in the profile's details); the person it's for opens it
 * with a new Wall·ette account and takes the wallet (HandoverHost).
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (iso: string): string => { const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const monthText = (m: string): string => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** In a family member's profile details: give the wallet to their own account. */
export const HandoverPanel: React.FC<{ profile: Profile }> = ({ profile }) => {
  const id = useId();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [links, setLinks] = useState<HandoverLink[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(user?.displayName || '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    return listenHandovers(db, uid, setLinks, e => log.warn('Hand-over links:', (e as { code?: string }).code || e.message));
  }, [uid]);
  const link = links.find(l => l.profile === profile.id && !l.done && (l.taken || Date.parse(l.expiresAt) > Date.now()));

  const make = async () => {
    setBusy(true);
    setNote(null);
    const r = await makeHandover(profile.id, name);
    if (!r.ok) setNote(r.message);
    else {
      const how = await shareInvite(handoverMessage(profile.name, r.link));
      setNote(how === 'copied' ? 'Link copied: paste it to them.' : how === 'failed' ? `The link: ${r.link}` : null);
    }
    setBusy(false);
  };
  const stop = async () => {
    setBusy(true);
    setNote(null);
    const r = await stopHandover(profile.id);
    setNote(r.ok ? 'The link is stopped.' : r.message);
    setBusy(false);
  };

  return (
    <div className="mt-4 rounded-2xl border border-black/[0.06] bg-zen-bg p-4 space-y-3">
      <div>
        <p className="text-[14px] font-semibold text-premium-charcoal">Their own account</p>
        <p className="text-[12px] text-muted-taupe mt-0.5">
          When {profile.name} can have a Wall·ette account of their own, hand this wallet over: its entries, accounts and budgets become theirs and leave yours. Then you see only what they choose to share, through Family or Shared.
        </p>
      </div>
      {link?.taken ? (
        <p className="text-[13px] font-semibold text-sage">{profile.name} is taking it now.</p>
      ) : link ? (
        <>
          <p className="text-[13px] text-premium-charcoal">A link is waiting for {profile.name}, until {dayText(link.expiresAt)}.</p>
          <div className="flex gap-2">
            <button onClick={make} disabled={busy} className={secondaryButton}>Send it again</button>
            <button onClick={stop} disabled={busy} className="shrink-0 px-4 rounded-2xl text-[14px] font-semibold text-rose">Stop it</button>
          </div>
        </>
      ) : open ? (
        <>
          <div>
            <Label htmlFor={`${id}-from`}>Your name, as {profile.name} knows you</Label>
            <input id={`${id}-from`} value={name} onChange={e => setName(e.target.value)} maxLength={40} placeholder="Papa, Amma" className={fieldClass} />
          </div>
          <button onClick={make} disabled={busy || !name.trim()} className={primaryButton}>{busy ? 'Making the link…' : 'Send them a link'}</button>
          <p className="text-[12px] text-muted-taupe">It works for {LINK_DAYS} days, for one person, with a new account. Nothing moves until they open it.</p>
        </>
      ) : (
        <button onClick={() => { tick(); setOpen(true); }} className={secondaryButton}>
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">move_up</span>
          Hand it over
        </button>
      )}
      {note && <p role="status" className="text-[12px] text-muted-taupe break-all">{note}</p>}
    </div>
  );
};

/**
 * A hand-over link waiting for this account: what it gives, and taking it.
 * Shown over whatever screen once the person has signed in.
 */
export const HandoverHost: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const code = useSyncExternalStore(onPendingHandover, pendingHandover);
  const [peek, setPeek] = useState<HandoverPeek | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!code) return;
    let stopped = false;
    setPeek(null);
    setProblem(null);
    setDone(null);
    void peekHandover(code).then(r => {
      if (stopped) return;
      if (r.ok) setPeek(r); else setProblem(r.message);
    });
    return () => { stopped = true; };
  }, [code]);

  if (!code) return null;
  const close = () => { clearPendingHandover(); setPeek(null); setProblem(null); };
  const take = async () => {
    setBusy(true);
    setProblem(null);
    const r = await takeHandover(code);
    if (r.ok) setDone(r.name); else setProblem(r.message);
    setBusy(false);
  };

  if (done) {
    return (
      <Sheet title="It's yours" icon="check_circle" onClose={() => { close(); onNavigate(AppScreen.DASHBOARD); }}>
        <div className="space-y-4">
          <p className="text-[14px] text-premium-charcoal">{done}'s wallet is this account's own now, with everything that was in it. It may take a moment to arrive.</p>
          <button onClick={() => { close(); onNavigate(AppScreen.DASHBOARD); }} className={primaryButton}>Open it</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={peek ? `${peek.name}'s wallet` : 'A wallet for you'} icon="move_down" onClose={close} busy={busy}>
      <div className="space-y-4">
        {!peek && !problem && <p className="text-[14px] text-muted-taupe">Looking at the link…</p>}
        {peek && (
          <>
            <p className="text-[14px] text-premium-charcoal">
              {peek.fromName} is handing you {peek.name}'s wallet: {peek.entries ? `${peek.entries.toLocaleString('en-IN')} ${peek.entries === 1 ? 'entry' : 'entries'}${peek.first ? ` since ${monthText(peek.first)}` : ''}` : 'no entries yet'}{peek.accounts ? `, ${peek.accounts} ${peek.accounts === 1 ? 'account' : 'accounts'}` : ''}.
            </p>
            <p className="text-[13px] text-muted-taupe">
              Taking it makes it this account's own wallet: its entries, accounts, budgets and rules. It leaves {peek.fromName}'s account; they see only what you choose to share with them, through Family or Shared.
            </p>
            {peek.ready ? (
              <button onClick={take} disabled={busy} className={primaryButton}>{busy ? 'Moving it across…' : 'Take it'}</button>
            ) : (
              <p className="text-[13px] text-rose">{peek.why}</p>
            )}
          </>
        )}
        {problem && <p role="alert" className="text-[13px] text-rose">{problem}</p>}
        <button onClick={close} disabled={busy} className={secondaryButton}>Not now</button>
      </div>
    </Sheet>
  );
};
