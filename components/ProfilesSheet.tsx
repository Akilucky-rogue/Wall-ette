import React, { useId, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useFamily } from '../context/FamilyContext';
import { useProfiles } from '../context/ProfilesContext';
import { useWallet } from '../context/WalletContext';
import { db } from '../services/firebase';
import { profileKey } from '../services/familyStore';
import { removeFromFamily } from '../services/familyInvites';
import { addProfile, deleteProfile, PROFILE_LIMITS, renameProfile, type Profile } from '../services/profileStore';
import { tick } from '../utils/haptics';
import { Avatar, fieldClass, Label, primaryButton, secondaryButton, Sheet } from './hub/common';

/**
 * Profiles you manage (from 1.9.0, docs/PLAN_1.9.0.md): your own wallet and
 * the wallets you keep for family who don't sign in. Switch between them,
 * add one (5 at most), rename, or delete one with its wallet.
 */
export const ProfilesSheet: React.FC<{ onClose: () => void; startAdding?: boolean }> = ({ onClose, startAdding = false }) => {
  const { user } = useAuth();
  const { profiles, active, switchTo } = useProfiles();
  const { currency } = useWallet();
  const { family, members } = useFamily();
  const id = useId();
  const [adding, setAdding] = useState(startAdding);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Profile | null>(null);
  const [rename, setRename] = useState('');
  const [deleting, setDeleting] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const uid = user?.uid;
  const full = profiles.length >= PROFILE_LIMITS.profiles;

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setNote(null);
    try { await fn(); after?.(); } catch (e) { setNote((e as Error).message || "That didn't save. Try again."); }
    setBusy(false);
  };
  const go = (profileId: string | null) => { tick(); switchTo(profileId); onClose(); };

  if (deleting) {
    return (
      <Sheet title={`Delete ${deleting.name}?`} icon="delete" onClose={() => setDeleting(null)} busy={busy}>
        <div className="space-y-4">
          <p className="text-[14px] text-premium-charcoal">
            {deleting.name}'s wallet goes for good: its entries, accounts, budgets and everything shared with your family. This can't be undone.
          </p>
          <button
            onClick={() => uid && run(async () => {
              // Out of the family first, with what it shared there.
              const key = profileKey(uid, deleting.id);
              if (family && members.some(m => m.uid === key)) {
                const out = await removeFromFamily(family.id, key);
                if (!out.ok) throw new Error(out.message);
              }
              if (active === deleting.id) switchTo(null);
              await deleteProfile(db, uid, deleting.id);
            }, () => setDeleting(null))}
            disabled={busy}
            className="w-full bg-rose text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all disabled:opacity-50"
          >
            {busy ? 'Deleting…' : `Delete ${deleting.name}`}
          </button>
          <button onClick={() => setDeleting(null)} disabled={busy} className={secondaryButton}>Keep</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title="Whose wallet" icon="switch_account" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        <ul className="divide-y divide-black/[0.04] rounded-2xl border border-black/[0.06] bg-zen-bg">
          <li>
            <button onClick={() => go(null)} aria-current={active === null} className="w-full flex items-center gap-3 px-4 py-3 text-left">
              <Avatar name={user?.displayName || user?.email || 'You'} size={32} />
              <span className="flex-1 font-semibold text-[15px] text-premium-charcoal">Your wallet</span>
              {active === null && <span className="material-symbols-outlined text-sage icon-fill" aria-hidden="true">check_circle</span>}
            </button>
          </li>
          {profiles.map(p => (
            <li key={p.id} className="flex items-center gap-2 pr-2">
              {editing?.id === p.id ? (
                <div className="flex-1 flex items-center gap-2 px-4 py-2">
                  <input aria-label={`New name for ${p.name}`} value={rename} onChange={e => setRename(e.target.value)} maxLength={PROFILE_LIMITS.name} className={fieldClass} />
                  <button
                    onClick={() => uid && run(() => renameProfile(db, uid, p.id, rename), () => setEditing(null))}
                    disabled={busy || !rename.trim()}
                    className="shrink-0 px-3 py-2 rounded-xl bg-sage text-white text-[13px] font-semibold"
                  >Save</button>
                </div>
              ) : (
                <>
                  <button onClick={() => go(p.id)} aria-current={active === p.id} className="flex-1 flex items-center gap-3 px-4 py-3 text-left min-w-0">
                    <Avatar name={p.name} size={32} />
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold text-[15px] text-premium-charcoal truncate">{p.name}</span>
                      <span className="block text-[12px] text-muted-taupe">A profile you manage</span>
                    </span>
                    {active === p.id && <span className="material-symbols-outlined text-sage icon-fill" aria-hidden="true">check_circle</span>}
                  </button>
                  <button onClick={() => { setEditing(p); setRename(p.name); }} aria-label={`Rename ${p.name}`} className="w-9 h-9 rounded-full flex items-center justify-center text-muted-taupe hover:bg-sage-light/40">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">edit</span>
                  </button>
                  <button onClick={() => setDeleting(p)} aria-label={`Delete ${p.name}`} className="w-9 h-9 rounded-full flex items-center justify-center text-rose hover:bg-rose-light/40">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">delete</span>
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>

        {adding ? (
          <div className="space-y-3">
            <div>
              <Label htmlFor={`${id}-name`}>Their name</Label>
              <input id={`${id}-name`} value={name} onChange={e => setName(e.target.value)} maxLength={PROFILE_LIMITS.name} placeholder="Amma, Riya" className={fieldClass} />
            </div>
            <p className="text-[12px] text-muted-taupe">
              A wallet you keep for someone who doesn't use Wall·ette: its own accounts, entries and budgets. Payments read from your apps, Split and your plan stay with your own wallet.
            </p>
            <button
              onClick={() => uid && run(async () => {
                const pid = await addProfile(db, uid, name, currency);
                switchTo(pid);
              }, onClose)}
              disabled={busy || !name.trim()}
              className={primaryButton}
            >
              {busy ? 'Adding…' : 'Add and open it'}
            </button>
          </div>
        ) : full ? (
          <p className="text-[13px] text-muted-taupe">You have {PROFILE_LIMITS.profiles} profiles, the most there can be.</p>
        ) : (
          <button onClick={() => { tick(); setAdding(true); }} className={secondaryButton}>
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">person_add</span>
            Add a profile
          </button>
        )}
        {note && <p role="alert" className="text-[13px] text-rose">{note}</p>}
      </div>
    </Sheet>
  );
};

/**
 * On Home, under the top bar: whose wallet is open, once there are profiles
 * (nobody else sees it). Opens the sheet to switch.
 */
/**
 * Whose wallet Home shows, once there are profiles you manage. `inBar`: the
 * button alone, for the web app's top bar on desktops. `desktopButton`
 * false: under the bar, the button leaves desktops (lg) to the bar's copy.
 */
export const ProfileChip: React.FC<{ inBar?: boolean; desktopButton?: boolean }> = ({ inBar = false, desktopButton = true }) => {
  const { profiles, activeProfile } = useProfiles();
  const [open, setOpen] = useState(false);
  if (profiles.length === 0 && !activeProfile) return null;
  const button = (
    <button
      onClick={() => { tick(); setOpen(true); }}
      aria-haspopup="dialog"
      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-semibold border ${activeProfile ? 'bg-sand-light border-sand-ink/20 text-sand-ink' : 'bg-white border-black/[0.06] text-premium-charcoal shadow-soft'}${desktopButton ? '' : ' lg:hidden'}`}
    >
      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">switch_account</span>
      {activeProfile ? `${activeProfile.name}'s wallet` : 'Your wallet'}
      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">expand_more</span>
    </button>
  );
  if (inBar) {
    return (
      <>
        {button}
        {open && <ProfilesSheet onClose={() => setOpen(false)} />}
      </>
    );
  }
  return (
    <>
      <div className={`px-5 lg:px-8 pt-1${desktopButton || activeProfile ? '' : ' lg:hidden'}`}>
        {button}
        {activeProfile && (
          <p className="text-[12px] text-muted-taupe mt-1.5">
            You're keeping {activeProfile.name}'s wallet. Payments read from your apps wait for your own.
          </p>
        )}
      </div>
      {open && <ProfilesSheet onClose={() => setOpen(false)} />}
    </>
  );
};
