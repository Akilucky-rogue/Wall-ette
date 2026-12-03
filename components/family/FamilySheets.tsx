import React, { useEffect, useId, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useWallet } from '../../context/WalletContext';
import { db } from '../../services/firebase';
import { useProfiles } from '../../context/ProfilesContext';
import {
  addProfileToFamily, LIMITS, profileKey, renameFamily, startFamily, trimShared, updateMe, updateMember,
  type Family, type FamilyMember, type Share,
} from '../../services/familyStore';
import type { Profile } from '../../services/profileStore';
import {
  clearPendingFamilyInvite, familyInviteMessage, joinFamily, leaveFamily, LINK_DAYS, makeFamilyLink, peekFamily,
  removeFromFamily, shareInvite, turnOffFamilyLinks, type FamilyPeek,
} from '../../services/familyInvites';
import { localDay } from '../../utils/dates';
import { tick } from '../../utils/haptics';
import { Avatar, fieldClass, Label, primaryButton, secondaryButton, Sheet } from '../hub/common';

// ── What a member shares ─────────────────────────────────────────────────────

export const SHARE_CHOICES: readonly { share: Share; title: string }[] = [
  { share: 'none', title: 'Nothing' },
  { share: 'totals', title: 'Monthly totals' },
  { share: 'entries', title: 'Every entry' },
];
export const shareTitle = (s: Share): string => SHARE_CHOICES.find(c => c.share === s)?.title ?? 'Nothing';
/** What a choice shares. `whose`: a profile's name; without it, yours. */
export function shareDetail(share: Share, whose?: string): string {
  const of = whose ? `${whose}'s` : 'your';
  if (share === 'none') return `The family sees ${of} name only.`;
  if (share === 'totals') return `Spent, in and sent to family each month, and ${of} spending by category.`;
  return "The totals, and each entry's day, payee, category and amount. Never notes or accounts.";
}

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

/** What you share, or a profile you manage (`whose`, its name), and from which month. */
const ShareChoice: React.FC<{ share: Share; back: number; onShare: (s: Share) => void; onBack: (b: number) => void; whose?: string }> = ({
  share, back, onShare, onBack, whose,
}) => {
  const id = useId();
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">{whose ? `What ${whose} shares` : 'What you share'}</legend>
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
                <span className="block text-[13px] text-muted-taupe mt-0.5 pl-7">{shareDetail(c.share, whose)}</span>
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
          <p className="text-[12px] text-muted-taupe mt-1.5">
            {whose
              ? `This device shares ${whose}'s months while ${whose}'s wallet is open, and keeps them up to date. Change it, or stop, any time.`
              : 'Your device shares these months and keeps them up to date. Change it, or stop, any time.'}
          </p>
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

const failed = (e: unknown): string =>
  (e as { code?: string }).code === 'unavailable' ? "You're offline. Try again when you're back online." : (e as Error).message || "That didn't save. Try again.";

/**
 * A profile you manage, in the family: added with what it shares and from
 * when, changed, or taken out. Its months are shared from this device while
 * its wallet is open; sharing less is taken out at once (trimShared).
 */
const ProfileInFamily: React.FC<{
  family: Family;
  uid: string;
  profile: Profile;
  member: FamilyMember | null;
  /** Its wallet is the one open. */
  open: boolean;
  onBack: () => void;
  onDone: (note: string) => void;
}> = ({ family, uid, profile, member, open, onBack, onDone }) => {
  const key = profileKey(uid, profile.id);
  const name = profile.name;
  const [share, setShare] = useState<Share>(member?.share ?? 'totals');
  const [back, setBack] = useState(member ? fromChoice(member.shareFrom) : 0);
  const [backChosen, setBackChosen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [takingOut, setTakingOut] = useState(false);

  const shareFrom = monthsBack(back);
  const newFrom = !!member && share !== 'none' && (backChosen || member.share === 'none') && shareFrom !== member.shareFrom;
  const changed = !member || share !== member.share || newFrom;
  const later = open || share === 'none' ? '' : ` It's shared when you open ${name}'s wallet.`;

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    try { onDone(await fn()); } catch (e) { setError(failed(e)); setBusy(false); }
  };
  const save = () => run(async () => {
    if (!member) {
      await addProfileToFamily(db, family.id, uid, profile, share, shareFrom);
      return `${name} is in the family.${later}`;
    }
    await updateMember(db, family.id, key, { share, ...(newFrom ? { shareFrom } : {}) });
    await trimShared(db, family.id, key, share, newFrom ? shareFrom : member.shareFrom);
    return share === 'none' ? `Saved. What ${name} shared is taken out.` : `Saved.${later}`;
  });
  const takeOut = () => run(async () => {
    const r = await removeFromFamily(family.id, key);
    if (!r.ok) throw new Error(r.message);
    return `${name} is out of the family.`;
  });

  if (takingOut) {
    return (
      <Sheet title={`Take ${name} out?`} icon="person_remove" onClose={() => setTakingOut(false)} busy={busy}>
        <div className="space-y-4">
          <p className="text-[14px] text-premium-charcoal">
            What {name} shared goes from {family.name}. {name}'s wallet stays, and you can add {name} again.
          </p>
          {error && <p role="alert" className="text-[13px] text-rose">{error}</p>}
          <button onClick={takeOut} disabled={busy} className="w-full bg-rose text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all disabled:opacity-50">
            {busy ? '…' : 'Take out'}
          </button>
          <button onClick={() => setTakingOut(false)} disabled={busy} className={secondaryButton}>Keep</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={member ? `${name} in ${family.name}` : `Add ${name} to ${family.name}`} icon="switch_account" onClose={onBack} busy={busy}>
      <div className="space-y-5">
        <p className="text-[14px] text-muted-taupe">
          A profile you manage. The family sees it as {name}, managed by you.
        </p>
        <ShareChoice share={share} back={back} onShare={setShare} onBack={b => { setBack(b); setBackChosen(true); }} whose={name} />
        {error && <p role="alert" className="text-[13px] text-rose">{error}</p>}
        {changed && (
          <button onClick={save} disabled={busy} className={primaryButton}>
            {busy ? '…' : member ? 'Save' : `Add ${name}`}
          </button>
        )}
        {member && (
          <button onClick={() => setTakingOut(true)} disabled={busy} className="w-full text-rose font-semibold py-3 rounded-2xl border border-rose/30 active:scale-[0.98] transition-all">
            Take {name} out of the family
          </button>
        )}
        <button onClick={onBack} disabled={busy} className={secondaryButton}>Back</button>
      </div>
    </Sheet>
  );
};

export const FamilySettingsSheet: React.FC<{
  family: Family;
  me: FamilyMember;
  members: FamilyMember[];
  isOwner: boolean;
  onClose: () => void;
  /** The owner's household budgets (components/family/FamilyBudgets.tsx). */
  onBudgets?: () => void;
}> = ({ family, me, members, isOwner, onClose, onBudgets }) => {
  const id = useId();
  const { profiles, active } = useProfiles();
  const [memberName, setMemberName] = useState(me.name);
  const [share, setShare] = useState<Share>(me.share);
  const [back, setBack] = useState(fromChoice(me.shareFrom));
  // The first month changes only when it's chosen here, or sharing starts again.
  const [backChosen, setBackChosen] = useState(false);
  const [familyName, setFamilyName] = useState(family.name);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'leave' } | { kind: 'remove'; member: FamilyMember } | null>(null);
  const [editing, setEditing] = useState<Profile | null>(null);

  const shareFrom = monthsBack(back);
  const newFrom = share !== 'none' && (backChosen || me.share === 'none') && shareFrom !== me.shareFrom;
  const changed = memberName.trim() !== me.name || share !== me.share || newFrom;
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setNote(null);
    try { await fn(); setNote(done); } catch (e) { setNote(failed(e)); }
    setBusy(false);
  };
  const byKey = new Map(members.map(m => [m.uid, m]));
  const nameOf = (uid?: string) => (uid && byKey.get(uid)?.name) || 'Someone';
  // Everyone else; your own profiles are below, with yours.
  const others = members.filter(m => m.uid !== me.uid && !(m.role === 'profile' && m.managedBy === me.uid));
  const accounts = others.filter(m => m.role !== 'profile');
  // Who the server hands the family to (functions/src/family.ts nextOwner): the longest in.
  const heir = isOwner ? accounts[0] ?? null : null;
  const mine = members.filter(m => m.role === 'profile' && m.managedBy === me.uid);
  // Family members' wallets can join the household; a business's or an HUF's
  // can't (from 1.13.0), though one already in it can still be taken out.
  const householdProfiles = profiles.filter(p => p.type === 'family' || byKey.has(profileKey(me.uid, p.id)));

  if (editing) {
    return (
      <ProfileInFamily
        family={family}
        uid={me.uid}
        profile={editing}
        member={byKey.get(profileKey(me.uid, editing.id)) ?? null}
        open={active === editing.id}
        onBack={() => setEditing(null)}
        onDone={done => { setEditing(null); setNote(done); }}
      />
    );
  }

  if (confirm) {
    const leaving = confirm.kind === 'leave';
    const profile = !leaving && confirm.member.role === 'profile';
    const title = leaving ? `Leave ${family.name}?` : `Remove ${confirm.member.name}?`;
    const body = leaving
      ? (accounts.length === 0
        ? `You are its only member, so the family and its links are deleted.${mine.length ? " Your profiles' wallets stay." : ''}`
        : `What you shared goes from the family.${mine.length ? ' Your profiles leave with you; their wallets stay.' : ''}${heir ? ` ${heir.name} becomes its owner.` : ''}`)
      : profile
        ? `What ${confirm.member.name} shared goes from the family. ${nameOf(confirm.member.managedBy)} keeps the profile and can add it again.`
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

  const saveMe = () => run(async () => {
    await updateMe(db, family.id, me.uid, { name: memberName, share, ...(newFrom ? { shareFrom } : {}) });
    // Less is taken out now, even while a profile's wallet is open.
    await trimShared(db, family.id, me.uid, share, newFrom ? shareFrom : me.shareFrom);
  }, share === 'none'
    ? 'Saved. What you shared is taken out.'
    : active ? 'Saved. Your months update when you switch back to your own wallet.' : 'Saved.');

  return (
    <Sheet title="Family settings" icon="settings" onClose={onClose} busy={busy}>
      <div className="space-y-5">
        <div>
          <Label htmlFor={`${id}-me`}>Your name in {family.name}</Label>
          <input id={`${id}-me`} value={memberName} onChange={e => setMemberName(e.target.value)} maxLength={LIMITS.memberName} className={fieldClass} />
        </div>
        <ShareChoice share={share} back={back} onShare={setShare} onBack={b => { setBack(b); setBackChosen(true); }} />
        {/* 1.15.0: the owner's "Family net worth: its own switch per member, off by default". */}
        {me.share !== 'none' && (
          <label className="flex items-start justify-between gap-3 cursor-pointer">
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-premium-charcoal">Your net worth in the household's</span>
              <span className="block text-[12px] text-muted-taupe leading-snug">Vault › Family adds what you own and owe to the household's net worth. Off unless you turn it on.</span>
            </span>
            <span className="relative inline-flex items-center shrink-0 mt-0.5">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={!!me.worth}
                disabled={busy}
                onChange={() => run(() => updateMe(db, family.id, me.uid, { worth: !me.worth }), me.worth ? "Your net worth is out of the household's." : "Your net worth is in the household's.")}
                aria-label="Your net worth in the household's"
              />
              <span className="w-11 h-6 bg-gray-200 rounded-full peer peer-checked:bg-sage after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full peer-checked:after:border-white" />
            </span>
          </label>
        )}
        {changed && (
          <button onClick={saveMe} disabled={busy || !memberName.trim()} className={primaryButton}>
            Save
          </button>
        )}

        {householdProfiles.length > 0 && (
          <div>
            <p className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">Profiles you manage</p>
            <ul className="divide-y divide-black/[0.04] rounded-2xl border border-black/[0.06] bg-zen-bg">
              {householdProfiles.map(p => {
                const inIt = byKey.get(profileKey(me.uid, p.id));
                return (
                  <li key={p.id}>
                    <button onClick={() => { tick(); setNote(null); setEditing(p); }} className="w-full flex items-center gap-3 px-4 py-3 text-left">
                      <Avatar name={p.name} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{p.name}</span>
                        <span className="block text-[12px] text-muted-taupe">{inIt ? shareTitle(inIt.share) : 'Not in the family'}</span>
                      </span>
                      <span className={`text-[13px] font-semibold px-2 py-1 ${inIt ? 'text-muted-taupe' : 'text-sage'}`}>{inIt ? 'Change' : 'Add'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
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

        {isOwner && onBudgets && (
          <button
            onClick={() => { tick(); onBudgets(); }}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl border border-black/[0.06] bg-zen-bg text-left"
          >
            <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">savings</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold text-premium-charcoal">Household budgets</span>
              <span className="block text-[12px] text-muted-taupe">
                {Object.keys(family.budgets ?? {}).length
                  ? `${Object.keys(family.budgets ?? {}).length} ${Object.keys(family.budgets ?? {}).length === 1 ? 'category' : 'categories'}, for everyone to see`
                  : 'Monthly limits by category, for everyone to see'}
              </span>
            </span>
            <span className="material-symbols-outlined text-muted-taupe/60 text-[20px]" aria-hidden="true">chevron_right</span>
          </button>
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
                    <span className="block text-[12px] text-muted-taupe">
                      {m.role === 'profile' ? `Managed by ${nameOf(m.managedBy)} · ${shareTitle(m.share)}` : shareTitle(m.share)}
                    </span>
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
