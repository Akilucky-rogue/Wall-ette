import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/firebase';
import { deleteBankProfile, listenBankProfiles, renameBankProfile } from '../../services/bankProfileStore';
import { BANK_PROFILE_LIMITS, type BankProfile } from '../../services/bankProfile';
import { log } from '../../utils/log';
import { Label, Sheet, fieldClass, primaryButton, secondaryButton, writeError } from '../hub/common';

// The Sheet takes Back itself (utils/backStack.ts).

/**
 * Import › Banks you've set up (from 1.10.0, docs/PLAN_YOUR_BANK.md; in
 * Account › Your data until 1.15.0): the layouts kept for statements
 * Wall-ette can't read yet, to rename or forget. Shown once there is one;
 * Import is where they're made.
 */
const BankSetups: React.FC<{ className?: string }> = ({ className }) => {
  const { user } = useAuth();
  const [setups, setSetups] = useState<BankProfile[] | null>(null);
  const [renaming, setRenaming] = useState<BankProfile | null>(null);
  const [name, setName] = useState('');
  const [forgetting, setForgetting] = useState<BankProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) { setSetups([]); return; }
    return listenBankProfiles(db, user.uid, setSetups, e => { log.warn('Bank set-ups not read:', e.message); setSetups([]); });
  }, [user]);

  if (!user || !setups || setups.length === 0) return null;

  const openRename = (p: BankProfile) => { setRenaming(p); setName(p.name); setError(''); };
  const rename = async () => {
    if (!renaming || !name.trim()) return;
    setBusy(true);
    try { await renameBankProfile(db, user.uid, renaming.id, name); setRenaming(null); }
    catch (e) { setError(writeError(e)); }
    finally { setBusy(false); }
  };
  const forget = async () => {
    if (!forgetting) return;
    setBusy(true);
    try { await deleteBankProfile(db, user.uid, forgetting.id); setForgetting(null); }
    catch (e) { setError(writeError(e)); }
    finally { setBusy(false); }
  };

  const since = (iso: string) => {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  return (
    <section aria-labelledby="bank-setups" className={className}>
      <h3 id="bank-setups" className="px-1 mb-2 text-[13px] font-semibold text-premium-charcoal">Banks you've set up</h3>
      <ul className="bg-white rounded-3xl shadow-soft border border-black/[0.02] overflow-hidden divide-y divide-premium-charcoal/[0.06]">
        {setups.map(p => (
          <li key={p.id} className="flex items-center gap-3 px-4 py-3.5">
            <span className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 bg-sand-light text-sand-ink">
              <span className="material-symbols-outlined icon-fill text-[20px]" aria-hidden="true">table_view</span>
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{p.name}</span>
              <span className="block text-[12px] text-muted-taupe truncate">
                {p.name !== p.bank ? `${p.bank} · ` : ''}{p.updatedAt !== p.createdAt ? `Changed ${since(p.updatedAt)}` : `Set up ${since(p.createdAt)}`}
              </span>
            </span>
            <button onClick={() => openRename(p)} className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-sage hover:bg-sage-light/50" aria-label={`Rename ${p.name}`} title="Rename">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">edit</span>
            </button>
            <button onClick={() => { setForgetting(p); setError(''); }} className="shrink-0 w-10 h-10 -ml-1 rounded-full flex items-center justify-center text-rose hover:bg-rose-light/40" aria-label={`Forget ${p.name}`} title="Forget">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">delete</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-[12px] text-muted-taupe px-1 mt-2 leading-snug">
        How to read statements from banks Wall-ette doesn't know yet, kept from your imports. Only the layout: no rows, amounts or names.
      </p>

      {renaming && (
        <Sheet title="Rename this set-up" icon="edit" onClose={() => setRenaming(null)} busy={busy}>
          <form onSubmit={e => { e.preventDefault(); void rename(); }} className="space-y-4">
            {error && <p role="alert" className="p-3 bg-rose-light/40 border border-rose/20 rounded-xl text-rose text-[13px] font-medium">{error}</p>}
            <div>
              <Label htmlFor="setup-name">Name</Label>
              <input id="setup-name" value={name} onChange={e => setName(e.target.value)} maxLength={BANK_PROFILE_LIMITS.name} className={fieldClass} autoFocus />
              <p className="text-[12px] text-muted-taupe mt-1.5">Its statements still go to {renaming.bank} accounts.</p>
            </div>
            <button type="submit" disabled={busy || !name.trim()} className={primaryButton}>Save</button>
          </form>
        </Sheet>
      )}

      {forgetting && (
        <Sheet title={`Forget ${forgetting.name}?`} icon="delete" onClose={() => setForgetting(null)} busy={busy}>
          {error && <p role="alert" className="mb-4 p-3 bg-rose-light/40 border border-rose/20 rounded-xl text-rose text-[13px] font-medium">{error}</p>}
          <p className="text-[14px] text-premium-charcoal leading-relaxed">
            Its next statement asks to be set up again. Entries you've already imported stay.
          </p>
          <div className="mt-5 space-y-2">
            <button onClick={() => { void forget(); }} disabled={busy} className={`${primaryButton} !bg-rose`}>Forget this set-up</button>
            <button onClick={() => setForgetting(null)} disabled={busy} className={secondaryButton}>Keep it</button>
          </div>
        </Sheet>
      )}
    </section>
  );
};

export default BankSetups;
