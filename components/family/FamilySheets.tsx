import React, { useEffect, useId, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useWallet } from '../../context/WalletContext';
import { db } from '../../services/firebase';
import { LIMITS, renameFamily, startFamily, updateMe, type Family, type FamilyMember, type Share } from '../../services/familyStore';
import {
  clearPendingFamilyInvite, familyInviteMessage, joinFamily, leaveFamily, LINK_DAYS, makeFamilyLink, peekFamily,
  removeFromFamily, shareInvite, turnOffFamilyLinks, type FamilyPeek,
} from '../../services/familyInvites';
import { localDay } from '../../utils/dates';
import { tick } from '../../utils/haptics';
import { Avatar, fieldClass, Label, primaryButton, secondaryButton, Sheet } from '../hub/common';

// ── What a member shares ─────────────────────────────────────────────────────

export const SHARE_CHOICES: readonly { share: Share; title: string; detail: string }[] = [
  { share: 'none', title: 'Nothing', detail: 'The family sees your name only.' },
  { share: 'totals', title: 'Monthly totals', detail: 'Spent, in and sent to family each month, and your spending by category.' },
  { share: 'entries', title: 'Every entry', detail: 'The totals, and each entry\'s day, payee, category and amount. Never notes or accounts.' },
];
export const shareTitle = (s: Share): string => SHARE_CHOICES.find(c => c.share === s)?.title ?? 'Nothing';

/** YYYY-MM, `back` months before this one. */
export function monthsBack(back: number, today = localDay()): string {
  const i = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 - back;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}
const FROM_CHOICES = [
  { back: 0, label: 'This month' },
  { back: 2, label: 'The last 3 months' },
  { back: 11, label: 'The last 12 months' },
] as const;
/**
 * The choice that shows a saved first month: the longest that doesn't start
 * before it, so saving without touching it never shares more.
 */
const fromChoice = (shareFrom: string): number => {
  const fit = [...FROM_CHOICES].reverse().find(c => monthsBack(c.back) >= shareFrom);
  return fit ? fit.back : 0;
};

export const longMonth = (month: string): string =>
  new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

/** What you share, and from which month. */
const ShareChoice: React.FC<{ share: Share; back: number; onShare: (s: Share) => void; onBack: (b: number) => void }> = ({ share, back, onShare, onBack }) => {
  const id = useId();
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">What you share</legend>
        <div role="radiogroup" className="space-y-2">
          {SHARE_CHOICES.map(c => {
            const on = c.share === share;
            return (
              <button
                key={c.share}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => { tick(); onShare(c.share); }}
                className={`w-full text-left rounded-2xl border px-4 py-3 transition-colors ${on ? 'border-sage bg-sage-light/40' : 'border-black/[0.06] bg-zen-bg hover:bg-sage-light/20'}`}
              >
                <span className="flex items-center gap-2 font-semibold text-[15px] text-premium-charcoal">
                  <span className={`material-symbols-outlined text-[20px] ${on ? 'text-sage' : 'text-muted-taupe'}`} aria-hidden="true">{on ? 'radio_button_checked' : 'radio_button_unchecked'}</span>
                  {c.title}
                </span>
                <span className="block text-[13px] text-muted-taupe mt-0.5 pl-7">{c.detail}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      {share !== 'none' && (
        <div>
          <Label htmlFor={`${id}-from`}>From</Label>
          <select id={`${id}-from`} value={back} onChange={e => onBack(Number(e.target.value))} className={fieldClass}>
            {FROM_CHOICES.map(c => <option key={c.back} value={c.back}>{c.label}</option>)}
          </select>
          <p className="text-[12px] text-muted-taupe mt-1.5">Your device shares these months and keeps them up to date. Change it, or stop, any time.</p>
        </div>
      )}
    </div>
  );
};

/** A starting name: the one you gave Wall·ette, Google's, or your email's first part. */
function useStartingName(): string {
  const { user } = useAuth();
  const { profileName } = useWallet();
  return (profileName || user?.displayName || user?.email?.split('@')[0] || '').slice(0, LIMITS.memberName);
}

// ── Start a family ───────────────────────────────────────────────────────────

export const StartFamilySheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { user } = useAuth();
  const starting = useStartingName();
  const id = useId();
  const [name, setName] = useState('');
  const [memberName, setMemberName] = useState(starting);
  const [share, setShare] = useState<Share>('totals');
  const [back, setBack] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      await startFamily(db, user.uid, { name, memberName, share, shareFrom: monthsBack(back) });
      onClose();
    } catch (e) {
      setError((e as { code?: string }).code === 'unavailable' ? "You're offline. Start the family when you're back online." : (e as Error).message || "That didn't work. Try again.");
      setBusy(false);
    }
  };

  return (
    <Sheet title="Start a family" icon="family_restroom" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        <p className="text-[14px] text-muted-taupe">See your household's money together. Each of you chooses what to share, and nobody sees a wallet.</p>
        <div>
          <Label htmlFor={`${id}-name`}>The family's name</Label>
          <input id={`${id}-name`} value={name} onChange={e => setName(e.target.value)} maxLength={LIMITS.familyName} placeholder="The Raos, Our home" className={fieldClass} />
        </div>
        <div>
          <Label htmlFor={`${id}-me`}>Your name in it</Label>
          <input id={`${id}-me`} value={memberName} onChange={e => setMemberName(e.target.value)} maxLength={LIMITS.memberName} className={fieldClass} />
        </div>
        <ShareChoice share={share} back={back} onShare={setShare} onBack={setBack} />
        {error && <p role="alert" className="text-[13px] text-rose">{error}</p>}
        <button onClick={start} disabled={busy || !name.trim() || !memberName.trim()} className={primaryButton}>
          {busy ? 'Starting…' : 'Start the family'}
        </button>
      </div>
    </Sheet>
  );
};

// ── Join from a link ─────────────────────────────────────────────────────────

export const JoinFamilySheet: React.FC<{ code: string; onDone: () => void }> = ({ code, onDone }) => {
  const starting = useStartingName();
  const id = useId();
  const [peek, setPeek] = useState<FamilyPeek | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [memberName, setMemberName] = useState(starting);
  const [share, setShare] = useState<Share>('totals');
  const [back, setBack] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    peekFamily(code).then(r => {
      if (!live) return;
      if (r.ok) setPeek(r); else setRefusal(r.message);
    });
    return () => { live = false; };
  }, [code]);

  const close = () => { clearPendingFamilyInvite(); onDone(); };
  const join = async () => {
    setBusy(true);
    const r = await joinFamily(code, { name: memberName, share, shareFrom: monthsBack(back) });
    if (r.ok) { tick(); close(); return; }
    setRefusal(r.message);
    setBusy(false);
  };

  const blocked = refusal ?? (peek?.inOther ? "You're in another family. Leave it first (Family → Settings), then open this link again." : peek?.full ? 'That family is full: it has 10 people.' : null);
  return (
    <Sheet title={peek ? `Join ${peek.name}` : 'A family link'} icon="family_restroom" onClose={close} busy={busy}>
      {!peek && !refusal && <p className="text-[14px] text-muted-taupe" aria-live="polite">Opening the link…</p>}
      {blocked && (
        <div className="space-y-4">
          <p role="alert" className="text-[14px] text-premium-charcoal">{blocked}</p>
          <button onClick={close} className={secondaryButton}>Close</button>
        </div>
      )}
      {peek && !blocked && peek.already && (
        <div className="space-y-4">
          <p className="text-[14px] text-premium-charcoal">You're already in {peek.name}.</p>
          <button onClick={close} className={primaryButton}>Open the family</button>
        </div>
      )}
      {peek && !blocked && !peek.already && (
        <div className="space-y-4">
          <p className="text-[14px] text-muted-taupe">
            {peek.invitedBy ? `${peek.invitedBy} invited you. ` : ''}
            {peek.people === 1 ? 'One person is in it.' : `${peek.people} people are in it.`} Choose what you share: you can change it any time, or leave.
          </p>
          <div>
            <Label htmlFor={`${id}-me`}>Your name in it</Label>
            <input id={`${id}-me`} value={memberName} onChange={e => setMemberName(e.target.value)} maxLength={LIMITS.memberName} className={fieldClass} />
          </div>
          <ShareChoice share={share} back={back} onShare={setShare} onBack={setBack} />
          <button onClick={join} disabled={busy || !memberName.trim()} className={primaryButton}>
            {busy ? 'Joining…' : `Join ${peek.name}`}
          </button>
        </div>
      )}
    </Sheet>
  );
};

// ── Invite (owner) ───────────────────────────────────────────────────────────

export const InviteFamilySheet: React.FC<{ family: Family; onClose: () => void }> = ({ family, onClose }) => {
  const [link, setLink] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    makeFamilyLink(family.id).then(r => {
      if (!live) return;
      if (r.ok) setLink(r.link); else setNote(r.message);
    });
    return () => { live = false; };
  }, [family.id]);

  const send = async () => {
    if (!link) return;
    const r = await shareInvite(familyInviteMessage({ link, family: family.name }));
    setNote(r === 'copied' ? 'Copied. Paste it in a message.' : r === 'failed' ? "Couldn't open sharing. Copy the link below instead." : null);
  };
  const off = async () => {
    setBusy(true);
    const r = await turnOffFamilyLinks(family.id);
    setBusy(false);
    if (r.ok) { setLink(null); setNote('Links turned off. Anyone with one can no longer join.'); }
    else setNote(r.message);
  };

  return (
    <Sheet title={`Invite to ${family.name}`} icon="person_add" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        <p className="text-[14px] text-muted-taupe">
          Send the link yourself, in any app. It works for {LINK_DAYS} days, for up to 10 people in all; each chooses what they share.
        </p>
        {link ? (
          <>
            {/* Without https://, the code stays on one line. */}
            <p className="rounded-2xl bg-zen-bg border border-black/[0.06] px-4 py-3 text-[14px] text-premium-charcoal break-all select-all">{link.replace(/^https:\/\//, '')}</p>
            <button onClick={send} className={primaryButton}>
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">share</span>
              Send the link
            </button>
            <button onClick={off} disabled={busy} className={secondaryButton}>Turn off links</button>
          </>
        ) : !note && <p className="text-[14px] text-muted-taupe" aria-live="polite">Making a link…</p>}
        {note && <p role="status" className="text-[13px] text-muted-taupe">{note}</p>}
      </div>
    </Sheet>
  );
};

// ── Settings ─────────────────────────────────────────────────────────────────

export const FamilySettingsSheet: React.FC<{
  family: Family;
  me: FamilyMember;
  members: FamilyMember[];
  isOwner: boolean;
  onClose: () => void;
}> = ({ family, me, members, isOwner, onClose }) => {
  const id = useId();
  const [memberName, setMemberName] = useState(me.name);
  const [share, setShare] = useState<Share>(me.share);
  const [back, setBack] = useState(fromChoice(me.shareFrom));
  // The first month changes only when it's chosen here, or sharing starts again.
  const [backChosen, setBackChosen] = useState(false);
  const [familyName, setFamilyName] = useState(family.name);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'leave' } | { kind: 'remove'; member: FamilyMember } | null>(null);

  const shareFrom = monthsBack(back);
  const newFrom = share !== 'none' && (backChosen || me.share === 'none') && shareFrom !== me.shareFrom;
  const changed = memberName.trim() !== me.name || share !== me.share || newFrom;
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setNote(null);
    try { await fn(); setNote(done); } catch (e) { setNote((e as Error).message || "That didn't save. Try again."); }
    setBusy(false);
  };
  const others = members.filter(m => m.uid !== me.uid);
  const heir = isOwner && others.length ? others[0] : null;

  if (confirm) {
    const leaving = confirm.kind === 'leave';
    const title = leaving ? `Leave ${family.name}?` : `Remove ${confirm.member.name}?`;
    const body = leaving
      ? (others.length === 0
        ? 'You are its only member, so the family and its links are deleted.'
        : `What you shared goes from the family.${heir ? ` ${heir.name} becomes its owner.` : ''}`)
      : `What ${confirm.member.name} shared goes from the family. They can join again with a new link.`;
    const go = async () => {
      setBusy(true);
      const r = leaving ? await leaveFamily(family.id) : await removeFromFamily(family.id, confirm.member.uid);
      setBusy(false);
      if (!r.ok) { setNote(r.message); setConfirm(null); return; }
      if (leaving) onClose(); else { setConfirm(null); setNote(`${confirm.member.name} is out of the family.`); }
    };
    return (
      <Sheet title={title} icon={leaving ? 'logout' : 'person_remove'} onClose={() => setConfirm(null)} busy={busy}>
        <div className="space-y-4">
          <p className="text-[14px] text-premium-charcoal">{body}</p>
          <button onClick={go} disabled={busy} className="w-full bg-rose text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all disabled:opacity-50">
            {busy ? '…' : leaving ? 'Leave the family' : 'Remove'}
          </button>
          <button onClick={() => setConfirm(null)} disabled={busy} className={secondaryButton}>Keep</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title="Family settings" icon="settings" onClose={onClose} busy={busy}>
      <div className="space-y-5">
        <div>
          <Label htmlFor={`${id}-me`}>Your name in {family.name}</Label>
          <input id={`${id}-me`} value={memberName} onChange={e => setMemberName(e.target.value)} maxLength={LIMITS.memberName} className={fieldClass} />
        </div>
        <ShareChoice share={share} back={back} onShare={setShare} onBack={b => { setBack(b); setBackChosen(true); }} />
        {changed && (
          <button
            onClick={() => run(() => updateMe(db, family.id, me.uid, { name: memberName, share, ...(newFrom ? { shareFrom } : {}) }), share === 'none' ? 'Saved. What you shared is being taken out.' : 'Saved.')}
            disabled={busy || !memberName.trim()}
            className={primaryButton}
          >
            Save
          </button>
        )}

        {isOwner && (
          <div className="space-y-2 pt-1">
            <Label htmlFor={`${id}-family`}>The family's name</Label>
            <div className="flex gap-2">
              <input id={`${id}-family`} value={familyName} onChange={e => setFamilyName(e.target.value)} maxLength={LIMITS.familyName} className={fieldClass} />
              {familyName.trim() && familyName.trim() !== family.name && (
                <button onClick={() => run(() => renameFamily(db, family.id, familyName), 'Renamed.')} disabled={busy} className="shrink-0 px-4 rounded-2xl bg-sage text-white font-semibold">Rename</button>
              )}
            </div>
          </div>
        )}

        {isOwner && others.length > 0 && (
          <div>
            <p className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">Members</p>
            <ul className="divide-y divide-black/[0.04] rounded-2xl border border-black/[0.06] bg-zen-bg">
              {others.map(m => (
                <li key={m.uid} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={m.name} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{m.name}</span>
                    <span className="block text-[12px] text-muted-taupe">{shareTitle(m.share)}</span>
                  </span>
                  <button onClick={() => setConfirm({ kind: 'remove', member: m })} className="text-[13px] font-semibold text-rose px-2 py-1">Remove</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {note && <p role="status" className="text-[13px] text-muted-taupe">{note}</p>}
        <button onClick={() => setConfirm({ kind: 'leave' })} disabled={busy} className="w-full text-rose font-semibold py-3 rounded-2xl border border-rose/30 active:scale-[0.98] transition-all">
          Leave the family
        </button>
      </div>
    </Sheet>
  );
};
