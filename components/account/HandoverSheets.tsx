import React, { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { AppScreen } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/firebase';
import {
  childAccountsOn, clearPendingHandover, handoverMessage, LINK_DAYS, listenHandovers, makeHandover, onPendingHandover, peekHandover,
  pendingHandover, shareInvite, stopHandover, takeHandover, type HandoverLink, type HandoverPeek,
} from '../../services/handover';
import type { Profile } from '../../services/profileTypes';
import { tick } from '../../utils/haptics';
import { log } from '../../utils/log';
import { PRIVACY_URL, TERMS_URL } from '../../utils/site';
import { fieldClass, Label, primaryButton, secondaryButton, Sheet } from '../hub/common';
import PlanLock from './PlanLock';
import { usePlan } from '../../services/plan';
import { atLeast } from '../../services/planRules';

/**
 * Handing a family member's profile over to their own account (from 1.13.0,
 * services/handover.ts): the person managing it makes and sends a link
 * (HandoverPanel, in the profile's details); the person it's for opens it
 * with a new Wall·ette account and takes the wallet (HandoverHost). Once
 * config/app.childAccounts is on, the panel asks whether they're under 18,
 * and for a child takes the parent's or guardian's consent.
 */

const legalLink = 'text-sage font-semibold underline';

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
  // Under-18s (config/app.childAccounts): whether they are, and the consent.
  const [childOk, setChildOk] = useState(false);
  const [under18, setUnder18] = useState<boolean | null>(null);
  const [consent, setConsent] = useState(false);

  useEffect(() => {
    if (!uid) return;
    return listenHandovers(db, uid, setLinks, e => log.warn('Hand-over links:', (e as { code?: string }).code || e.message));
  }, [uid]);
  useEffect(() => {
    if (!open) return;
    let stopped = false;
    void childAccountsOn(db).then(on => { if (!stopped) setChildOk(on); });
    return () => { stopped = true; };
  }, [open]);
  const link = links.find(l => l.profile === profile.id && !l.done && (l.taken || Date.parse(l.expiresAt) > Date.now()));
  const answered = !childOk || under18 === false || (under18 === true && consent);
  // Handing a profile over is Plus's, with profiles; a link already sent can still be stopped.
  const handoverOpen = atLeast(usePlan().access, 'plus');

  const make = async (child = childOk && under18 === true) => {
    setBusy(true);
    setNote(null);
    const r = await makeHandover(profile.id, name, child);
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
          <p className="text-[13px] text-premium-charcoal">
            A link is waiting for {profile.name}, until {dayText(link.expiresAt)}.
            {link.child && ' Sending it again confirms your consent again.'}
          </p>
          <div className="flex gap-2">
            <button onClick={() => void make(link.child)} disabled={busy} className={secondaryButton}>Send it again</button>
            <button onClick={stop} disabled={busy} className="shrink-0 px-4 rounded-2xl text-[14px] font-semibold text-rose">Stop it</button>
          </div>
        </>
      ) : !handoverOpen ? (
        <PlanLock reason="profiles" compact />
      ) : open ? (
        <>
          <div>
            <Label htmlFor={`${id}-from`}>Your name, as {profile.name} knows you</Label>
            <input id={`${id}-from`} value={name} onChange={e => setName(e.target.value)} maxLength={40} placeholder="Papa, Amma" className={fieldClass} />
          </div>
          {childOk && (
            <div>
              <p id={`${id}-age`} className="text-[13px] font-semibold text-premium-charcoal">Is {profile.name} under 18?</p>
              <div role="radiogroup" aria-labelledby={`${id}-age`} className="mt-2 bg-premium-charcoal/[0.06] shadow-pressed rounded-full p-1 flex gap-1">
                {([[false, 'No, 18 or over'], [true, 'Yes, under 18']] as const).map(([value, label]) => (
                  <button
                    key={label}
                    type="button"
                    role="radio"
                    aria-checked={under18 === value}
                    onClick={() => { tick(); setUnder18(value); setConsent(false); }}
                    className={`flex-1 py-2 rounded-full text-[13px] font-semibold transition-all ${under18 === value ? 'bg-white shadow-soft text-premium-charcoal' : 'text-muted-taupe'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {childOk && under18 && (
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[var(--sage)] shrink-0" />
              <span className="text-[12px] text-premium-charcoal leading-relaxed">
                I'm 18 or over and {profile.name}'s parent or lawful guardian. I agree to {profile.name} having their own Wall·ette account, under its{' '}
                <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className={legalLink} onClick={e => e.stopPropagation()}>Terms</a> and{' '}
                <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className={legalLink} onClick={e => e.stopPropagation()}>Privacy policy</a>,
                and I'm responsible for their use of it until they turn 18.
              </span>
            </label>
          )}
          <button onClick={() => void make()} disabled={busy || !name.trim() || !answered} className={primaryButton}>{busy ? 'Making the link…' : 'Send them a link'}</button>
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
  // An adult's link: the person taking it says they're 18 or over.
  const [over18, setOver18] = useState(false);
  const [childOk, setChildOk] = useState(false);

  useEffect(() => {
    if (!code) return;
    let stopped = false;
    setPeek(null);
    setProblem(null);
    setDone(null);
    setOver18(false);
    void peekHandover(code).then(r => {
      if (stopped) return;
      if (r.ok) setPeek(r); else setProblem(r.message);
    });
    void childAccountsOn(db).then(on => { if (!stopped) setChildOk(on); });
    return () => { stopped = true; };
  }, [code]);

  if (!code) return null;
  const close = () => { clearPendingHandover(); setPeek(null); setProblem(null); };
  const take = async () => {
    setBusy(true);
    setProblem(null);
    const r = await takeHandover(code, !peek?.child && over18);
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
            {peek.child && (
              <p className="text-[13px] text-premium-charcoal bg-sage-light/40 rounded-2xl px-4 py-3">
                As your parent or guardian, {peek.fromName} has agreed to you having your own Wall·ette account, under its{' '}
                <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className={legalLink}>Terms</a> and{' '}
                <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className={legalLink}>Privacy policy</a>.
              </p>
            )}
            {peek.ready && !peek.child && (
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" checked={over18} onChange={e => setOver18(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[var(--sage)] shrink-0" />
                <span className="text-[13px] text-premium-charcoal leading-relaxed">
                  I'm 18 or over.
                  {childOk && <span className="block text-[12px] text-muted-taupe mt-0.5">Under 18? Ask {peek.fromName} to send you a link for someone under 18, as your parent or guardian.</span>}
                </span>
              </label>
            )}
            {peek.ready ? (
              <button onClick={take} disabled={busy || (!peek.child && !over18)} className={primaryButton}>{busy ? 'Moving it across…' : 'Take it'}</button>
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
