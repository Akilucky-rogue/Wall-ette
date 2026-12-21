import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useFamily } from '../../context/FamilyContext';
import { useProfiles } from '../../context/ProfilesContext';
import { useWallet } from '../../context/WalletContext';
import { db } from '../../services/firebase';
import { profileKey } from '../../services/familyStore';
import { removeFromFamily } from '../../services/familyInvites';
import { addProfile, deleteProfile, PROFILE_LIMITS, updateProfile, type Profile } from '../../services/profileStore';
import { profileLine, TYPE_ICONS, type ProfileDetails, type ProfileType } from '../../services/profileTypes';
import { TransactionType } from '../../types';
import { localDay, toDay } from '../../utils/dates';
import { tick } from '../../utils/haptics';
import { Avatar, secondaryButton, Sheet } from '../hub/common';
import { ProfileEditor, ProfileTypePicker } from './ProfileEditor';
import { HandoverPanel } from './HandoverSheets';
import PlanLock from './PlanLock';
import { usePlan } from '../../services/plan';
import { limitsOf } from '../../services/planRules';

/** A profile's mark: a family member's initial, a business's or an HUF's sign. */
export const ProfileMark: React.FC<{ profile: Pick<Profile, 'name' | 'type'>; size?: number }> = ({ profile, size = 32 }) =>
  profile.type === 'family' ? <Avatar name={profile.name} size={size} /> : (
    <span className="rounded-xl bg-sand-light text-sand-ink flex items-center justify-center shrink-0" style={{ width: size, height: size }} aria-hidden="true">
      <span className="material-symbols-outlined" style={{ fontSize: Math.round(size * 0.6) }}>{TYPE_ICONS[profile.type]}</span>
    </span>
  );

const ADD_TITLES: Record<ProfileType, string> = { family: 'Someone in your family', business: 'A business', huf: 'A Hindu Undivided Family' };

/** How an open profile is named: "Riya's wallet", or a business's or an HUF's own name. */
export const walletLabel = (p: Pick<Profile, 'name' | 'type'>): string => (p.type === 'family' ? `${p.name}'s wallet` : p.name);

/**
 * Profiles you manage (from 1.9.0, docs/PLAN_1.9.0.md): your own wallet and
 * the wallets you keep for someone else. From 1.13.0 each is a family
 * member's, a business's or an HUF's (services/profileTypes.ts): pick which
 * when adding, then its details. Switch between them, add one (5 at most),
 * change one's details, or delete one with its wallet.
 */
export const ProfilesSheet: React.FC<{ onClose: () => void; startAdding?: boolean | ProfileType }> = ({ onClose, startAdding = false }) => {
  const { user } = useAuth();
  const { profiles, active, switchTo } = useProfiles();
  const { currency } = useWallet();
  const { family, members } = useFamily();
  // Adding: picking a type (null), then its details.
  const [adding, setAdding] = useState<{ type: ProfileType | null } | null>(startAdding ? { type: startAdding === true ? null : startAdding } : null);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [deleting, setDeleting] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const uid = user?.uid;
  // Profiles you manage are Plus's (up to 5); ones made before stay, to open and change.
  const most = Math.min(PROFILE_LIMITS.profiles, limitsOf(usePlan().access).profiles);
  const full = profiles.length >= PROFILE_LIMITS.profiles;
  const planFull = !full && profiles.length >= most;

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setNote(null);
    try { await fn(); after?.(); } catch (e) { setNote((e as Error).message || "That didn't save. Try again."); }
    setBusy(false);
  };
  const go = (profileId: string | null) => { tick(); switchTo(profileId); onClose(); };

  if (deleting) {
    const what = deleting.type === 'business' ? 'its entries, accounts, budgets, invoices and everything shared from it'
      : deleting.type === 'huf' ? 'its entries, accounts, budgets and everything shared from it'
      : 'its entries, accounts, budgets and everything shared with your family';
    return (
      <Sheet title={`Delete ${deleting.name}?`} icon="delete" onClose={() => setDeleting(null)} busy={busy}>
        <div className="space-y-4">
          <p className="text-[14px] text-premium-charcoal">
            {deleting.name}'s wallet goes for good: {what}. This can't be undone.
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
            }, () => { setDeleting(null); setEditing(null); })}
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

  if (editing) {
    const p = editing;
    return (
      <Sheet title={p.name} icon={TYPE_ICONS[p.type]} onClose={() => setEditing(null)} busy={busy}>
        <ProfileEditor
          initial={{ ...p }}
          typeChangeable
          saveText="Save"
          busyText="Saving…"
          busy={busy}
          onSave={(d: ProfileDetails) => uid && run(() => updateProfile(db, uid, p.id, d), () => setEditing(null))}
        />
        {note && <p role="alert" className="text-[13px] text-rose mt-3">{note}</p>}
        {p.type === 'family' && <HandoverPanel profile={p} />}
        <button onClick={() => setDeleting(p)} disabled={busy} className="mt-3 w-full py-3 rounded-2xl text-[15px] font-semibold text-rose hover:bg-rose-light/30 flex items-center justify-center gap-2">
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">delete</span>
          Delete {p.name}'s wallet
        </button>
      </Sheet>
    );
  }

  if (adding && planFull) {
    return (
      <Sheet title="Add a profile" icon="person_add" onClose={() => (startAdding ? onClose() : setAdding(null))}>
        <PlanLock reason="profiles" />
      </Sheet>
    );
  }
  if (adding) {
    const type = adding.type;
    return (
      <Sheet title={type ? ADD_TITLES[type] : 'Add a profile'} icon={type ? TYPE_ICONS[type] : 'person_add'} onClose={() => (startAdding ? onClose() : setAdding(null))} busy={busy}>
        {type === null ? (
          <div className="space-y-4">
            <ProfileTypePicker onPick={t => { tick(); setAdding({ type: t }); }} />
            <p className="text-[12px] text-muted-taupe">
              Each has its own accounts, entries and budgets. Payments read from your apps, Split and your plan stay with your own wallet.
            </p>
          </div>
        ) : (
          <>
            <ProfileEditor
              initial={type === 'business' ? { name: '', type, does: 'freelance', form: 'proprietorship' } : { name: '', type }}
              saveText="Add and open it"
              busyText="Adding…"
              busy={busy}
              onSave={(d: ProfileDetails) => uid && run(async () => {
                const pid = await addProfile(db, uid, d, currency);
                switchTo(pid);
              }, onClose)}
            />
            {note && <p role="alert" className="text-[13px] text-rose mt-3">{note}</p>}
            <button onClick={() => { setNote(null); setAdding({ type: null }); }} disabled={busy} className="mt-2 w-full py-2.5 text-[14px] font-semibold text-muted-taupe hover:text-premium-charcoal">
              Choose another kind
            </button>
          </>
        )}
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
            <li key={p.id} className="flex items-center gap-1 pr-2">
              <button onClick={() => go(p.id)} aria-current={active === p.id} className="flex-1 flex items-center gap-3 px-4 py-3 text-left min-w-0">
                <ProfileMark profile={p} />
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold text-[15px] text-premium-charcoal truncate">{p.name}</span>
                  <span className="block text-[12px] text-muted-taupe truncate">{profileLine(p)}</span>
                </span>
                {active === p.id && <span className="material-symbols-outlined text-sage icon-fill" aria-hidden="true">check_circle</span>}
              </button>
              <button onClick={() => { tick(); setNote(null); setEditing(p); }} aria-label={`Change ${p.name}'s details`} className="w-9 h-9 rounded-full flex items-center justify-center text-muted-taupe hover:bg-sage-light/40 shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">edit</span>
              </button>
            </li>
          ))}
        </ul>

        {full ? (
          <p className="text-[13px] text-muted-taupe">You have {PROFILE_LIMITS.profiles} profiles, the most there can be.</p>
        ) : (
          <button onClick={() => { tick(); setNote(null); setAdding({ type: null }); }} className={secondaryButton}>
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
 * Under the chip on Home, while a profile is open: whose wallet this is, and
 * a family member's allowance left this month (counted spending against it).
 */
const ProfileNote: React.FC<{ profile: Profile }> = ({ profile }) => {
  const { counted, formatWhole } = useWallet();
  const month = localDay().slice(0, 7);
  let spent = 0;
  if (profile.allowance) {
    for (const t of counted) if (t.type === TransactionType.EXPENSE && toDay(t.date).startsWith(month)) spent += t.amount;
  }
  const allowance = (profile.allowance ?? 0) / 100;
  const left = allowance - spent;
  const what = profile.type === 'business' ? `${profile.name}'s books` : profile.type === 'huf' ? `${profile.name}'s accounts` : `${profile.name}'s wallet`;
  return (
    <>
      <p className="text-[12px] text-muted-taupe mt-1.5">
        You're keeping {what}. Payments read from your apps wait for your own.
      </p>
      {profile.allowance ? (
        <p className={`text-[13px] font-semibold mt-1 ${left < 0 ? 'text-rose' : 'text-premium-charcoal'}`}>
          {left >= 0 ? `${formatWhole(left)} left of the ${formatWhole(allowance)} allowance this month` : `${formatWhole(-left)} over the ${formatWhole(allowance)} allowance this month`}
        </p>
      ) : null}
    </>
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
      {activeProfile ? walletLabel(activeProfile) : 'Your wallet'}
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
        {activeProfile && <ProfileNote profile={activeProfile} />}
      </div>
      {open && <ProfilesSheet onClose={() => setOpen(false)} />}
    </>
  );
};
