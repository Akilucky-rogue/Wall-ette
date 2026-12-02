import React, { useEffect, useId, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useProfiles } from '../../context/ProfilesContext';
import { useShared } from '../../context/SharedContext';
import { useWallet } from '../../context/WalletContext';
import { accountSummaries } from '../../services/accounts';
import { db } from '../../services/firebase';
import { fyStart, indiaDay, shareAccountNames } from '../../services/sharedCopy';
import {
  changeShare, clearPendingShare, LEVEL_DETAIL, LINK_DAYS, makeShare, openShare, peekShare, relinkShare, shareInvite,
  shareLinkMessage, stopShare, type ShareChoice, type SharePeek,
} from '../../services/shareInvites';
import { answerQuestion, deleteQuestion, LEVEL_NAMES, LEVELS, LIMITS, type Level, type Period, type Share, type ShareQuestion } from '../../services/shareStore';
import { tick } from '../../utils/haptics';
import { dayLabel, fieldClass, Label, money, onDay, primaryButton, secondaryButton, Sheet } from '../hub/common';
import { localDay } from '../../utils/dates';

// ── Words ────────────────────────────────────────────────────────────────────

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthIndex = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const monthOf = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
/** "Nov 2026". */
export const monthText = (m: string): string => `${MONTH_SHORT[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** "FY 2025–26", for the year starting in April of `start`. */
// A word joiner after the dash keeps "2025–26" on one line.
export const fyText = (start: string): string => `FY ${start.slice(0, 4)}–\u2060${String(Number(start.slice(0, 4)) + 1).slice(2)}`;

/** The months a share covers, as the server words them (functions/src/shared.ts periodText). */
export function periodText(s: { period: Period; from?: string }): string {
  if (s.period === 'last12') return 'The last 12 months';
  if (s.period === 'fy') return fyText(fyStart(s.from ?? ''));
  return `From ${monthText(s.from ?? '')}`;
}
/** "1 Jan 2027", or "Until you stop it". */
export function untilText(untilDay: string | null | undefined): string {
  if (!untilDay) return 'Until you stop it';
  const [y, m, d] = untilDay.split('-').map(Number);
  return `Until ${d} ${MONTH_SHORT[m - 1]} ${y}`;
}
export const accountsText = (s: { allAccounts: boolean; accountNames: string[] }): string =>
  s.allAccounts ? 'All accounts' : s.accountNames.join(', ') || 'No accounts';

/** What each level shows, inside a sentence: "My CA will see a monthly summary…". */
export const LEVEL_PHRASE: Record<Level, string> = { balances: 'the balances', summary: 'a monthly summary', entries: 'every entry' };

/** "A", "A and B", "A, B and C". */
const listText = (names: string[]): string =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** What a share shows, in one line: "Summary · All accounts · The last 12 months". */
export const shareLine = (s: Pick<Share, 'level' | 'allAccounts' | 'accountNames' | 'period' | 'from'>): string =>
  `${LEVEL_NAMES[s.level]} · ${accountsText(s)} · ${periodText(s)}`;

const failed = (e: unknown): string =>
  (e as { code?: string }).code === 'unavailable' ? "You're offline. Try again when you're back online." : (e as Error).message || "That didn't work. Try again.";

/** A starting name: the one you gave Wall·ette, Google's, or your email's first part. */
function useStartingName(): string {
  const { user } = useAuth();
  const { profileName } = useWallet();
  return (profileName || user?.displayName || user?.email?.split('@')[0] || '').slice(0, 40);
}

// ── Choosing what to share ───────────────────────────────────────────────────

interface Form {
  label: string;
  ownerName: string;
  level: Level;
  notes: boolean;
  allAccounts: boolean;
  keys: string[];
  period: Period;
  /** For "from": the first month. */
  fromMonth: string;
  /** For "fy": the year's first month (April). */
  fyFrom: string;
  ends: boolean;
  untilDay: string;
}

/** The wallet's accounts to choose from: what the owner calls them, and what the person shared with sees. */
function useAccountChoices(): { key: string; label: string; sub?: string; shared: string }[] {
  const { transactions, cashMoves, accounts, unassignedOpening } = useWallet();
  return useMemo(() => {
    const s = accountSummaries([...transactions, ...cashMoves], accounts, unassignedOpening);
    const list = [...s.accounts, ...(s.other ? [s.other] : [])];
    const names = shareAccountNames(list.map(a => a.key), accounts);
    return list.map(a => ({
      key: a.key,
      label: a.label,
      sub: [a.plain, a.archived ? 'Archived' : ''].filter(Boolean).join(' · ') || undefined,
      shared: names.get(a.key) ?? 'Account',
    }));
  }, [transactions, cashMoves, accounts, unassignedOpening]);
}

/** The financial years a share may be of: this one and the three before it (as the server allows). */
function fyChoices(today: string): string[] {
  const now = monthIndex(today.slice(0, 7));
  const earliest = now - 35;
  const out: string[] = [];
  for (let start = monthIndex(fyStart(today.slice(0, 7))); start >= earliest - 11 && out.length < 4; start -= 12) out.push(monthOf(start));
  return out;
}

const RadioCard: React.FC<{ on: boolean; title: string; detail?: string; onPick: () => void }> = ({ on, title, detail, onPick }) => (
  <button
    type="button"
    role="radio"
    aria-checked={on}
    onClick={() => { tick(); onPick(); }}
    className={`w-full text-left rounded-2xl border px-4 py-3 transition-colors ${on ? 'border-sage bg-sage-light/40' : 'border-black/[0.06] bg-zen-bg hover:bg-sage-light/20'}`}
  >
    <span className="flex items-center gap-2 font-semibold text-[15px] text-premium-charcoal">
      <span className={`material-symbols-outlined text-[20px] ${on ? 'text-sage' : 'text-muted-taupe'}`} aria-hidden="true">{on ? 'radio_button_checked' : 'radio_button_unchecked'}</span>
      {title}
    </span>
    {detail && <span className="block text-[13px] text-muted-taupe mt-0.5 pl-7">{detail}</span>}
  </button>
);

const CheckRow: React.FC<{ on: boolean; title: string; detail?: string; onToggle: () => void }> = ({ on, title, detail, onToggle }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={on}
    onClick={() => { tick(); onToggle(); }}
    className={`w-full text-left flex items-center gap-3 rounded-2xl px-4 py-3 border transition-colors ${on ? 'bg-sage-light/40 border-sage' : 'bg-zen-bg border-black/[0.06]'}`}
  >
    <span className="flex-1 min-w-0">
      <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{title}</span>
      {detail && <span className="block text-[12px] text-muted-taupe truncate">{detail}</span>}
    </span>
    <span className={`material-symbols-outlined text-[22px] ${on ? 'text-sage icon-fill' : 'text-muted-taupe/40'}`} aria-hidden="true">{on ? 'check_box' : 'check_box_outline_blank'}</span>
  </button>
);

/**
 * The choices, for a new share or a change to one. `accountsFixed`: the
 * share is of another wallet than the one open, so its accounts can't be
 * chosen here (they'd be this wallet's); the words say which it shares.
 */
const ShareFields: React.FC<{ form: Form; set: (f: Partial<Form>) => void; newShare: boolean; accountsFixed?: { text: string; whose: string } }> = ({ form, set, newShare, accountsFixed }) => {
  const id = useId();
  const accounts = useAccountChoices();
  const today = indiaDay();
  const months = useMemo(() => {
    const now = monthIndex(today.slice(0, 7));
    return Array.from({ length: 36 }, (_, i) => monthOf(now - i));
  }, [today]);
  const years = useMemo(() => fyChoices(today), [today]);
  const tomorrow = useMemo(() => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }, [today]);
  const latest = useMemo(() => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 730); return d.toISOString().slice(0, 10); }, [today]);
  const toggle = (key: string) => set({ keys: form.keys.includes(key) ? form.keys.filter(k => k !== key) : [...form.keys, key] });

  return (
    <div className="space-y-5">
      {newShare && (
        <>
          <div>
            <Label htmlFor={`${id}-who`}>Who it's for</Label>
            <input id={`${id}-who`} value={form.label} onChange={e => set({ label: e.target.value })} maxLength={40} placeholder="My CA, Dad" className={fieldClass} />
          </div>
          <div>
            <Label htmlFor={`${id}-me`}>Your name, as they see it</Label>
            <input id={`${id}-me`} value={form.ownerName} onChange={e => set({ ownerName: e.target.value })} maxLength={40} className={fieldClass} />
          </div>
        </>
      )}

      <fieldset>
        <legend className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">How much they see</legend>
        <div role="radiogroup" className="space-y-2">
          {LEVELS.map(level => (
            <RadioCard key={level} on={form.level === level} title={LEVEL_NAMES[level]} detail={LEVEL_DETAIL[level]} onPick={() => set({ level })} />
          ))}
        </div>
        {form.level === 'entries' && (
          <div className="mt-2">
            <CheckRow on={form.notes} title="Notes too" detail="The notes you wrote on entries" onToggle={() => set({ notes: !form.notes })} />
          </div>
        )}
      </fieldset>

      {accountsFixed ? (
        <div>
          <p className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">Which accounts</p>
          <p className="text-[14px] text-premium-charcoal">{accountsFixed.text}</p>
          <p className="text-[12px] text-muted-taupe mt-1">To choose others, open {accountsFixed.whose} wallet first.</p>
        </div>
      ) : (
      <fieldset>
        <legend className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">Which accounts</legend>
        <div role="radiogroup" className="grid grid-cols-2 gap-2">
          <RadioCard on={form.allAccounts} title="All" onPick={() => set({ allAccounts: true })} />
          <RadioCard on={!form.allAccounts} title="Some" onPick={() => set({ allAccounts: false })} />
        </div>
        {!form.allAccounts && (
          <div className="space-y-2 mt-2">
            {accounts.length === 0 && <p className="text-[13px] text-muted-taupe">No accounts yet. Import a statement first, or share all.</p>}
            {accounts.map(a => (
              <CheckRow key={a.key} on={form.keys.includes(a.key)} title={a.label} detail={`They see "${a.shared}"${a.sub ? ` · ${a.sub}` : ''}`} onToggle={() => toggle(a.key)} />
            ))}
            {form.keys.length > LIMITS.accounts && <p className="text-[12px] text-rose">At most {LIMITS.accounts} accounts.</p>}
          </div>
        )}
        <p className="text-[12px] text-muted-taupe mt-1.5">They see each account's name, never its number.</p>
      </fieldset>
      )}

      <fieldset>
        <legend className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">Which months</legend>
        <div role="radiogroup" className="space-y-2">
          <RadioCard on={form.period === 'last12'} title="The last 12 months" detail="Rolls on: each new month comes in, the oldest goes." onPick={() => set({ period: 'last12' })} />
          <RadioCard on={form.period === 'from'} title="From a month" detail="To now, as months go by." onPick={() => set({ period: 'from' })} />
          <RadioCard on={form.period === 'fy'} title="A financial year" detail="April to March, for tax." onPick={() => set({ period: 'fy' })} />
        </div>
        {form.period === 'from' && (
          <div className="mt-2">
            <Label htmlFor={`${id}-from`}>From</Label>
            <select id={`${id}-from`} value={form.fromMonth} onChange={e => set({ fromMonth: e.target.value })} className={fieldClass}>
              {months.map(m => <option key={m} value={m}>{monthText(m)}</option>)}
            </select>
          </div>
        )}
        {form.period === 'fy' && (
          <div className="mt-2">
            <Label htmlFor={`${id}-fy`}>Year</Label>
            <select id={`${id}-fy`} value={form.fyFrom} onChange={e => set({ fyFrom: e.target.value })} className={fieldClass}>
              {years.map(y => <option key={y} value={y}>{fyText(y)}</option>)}
            </select>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className="block text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1.5">Until</legend>
        <div role="radiogroup" className="grid grid-cols-2 gap-2">
          <RadioCard on={!form.ends} title="I stop it" onPick={() => set({ ends: false })} />
          <RadioCard on={form.ends} title="A day" onPick={() => set({ ends: true, untilDay: form.untilDay || tomorrow })} />
        </div>
        {form.ends && (
          <div className="mt-2">
            <Label htmlFor={`${id}-until`}>The last day they see it</Label>
            <input id={`${id}-until`} type="date" value={form.untilDay} min={tomorrow} max={latest} onChange={e => set({ untilDay: e.target.value })} className={fieldClass} />
          </div>
        )}
      </fieldset>
    </div>
  );
};

const formOf = (s: Share | null, name: string, keys: string[]): Form => {
  const today = indiaDay();
  return {
    label: s?.label ?? '',
    ownerName: s?.ownerName ?? name,
    level: s?.level ?? 'summary',
    notes: s?.notes ?? false,
    allAccounts: s?.allAccounts ?? true,
    keys,
    period: s?.period ?? 'last12',
    fromMonth: s?.period === 'from' ? s.from : monthOf(monthIndex(today.slice(0, 7)) - 11),
    fyFrom: s?.period === 'fy' ? s.from : fyStart(today.slice(0, 7)),
    ends: !!s?.untilDay,
    untilDay: s?.untilDay ?? '',
  };
};

/** Why the form can't be sent yet, or null. */
function formProblem(f: Form, newShare: boolean): string | null {
  if (newShare && !f.label.trim()) return 'Say who this is for.';
  if (newShare && !f.ownerName.trim()) return 'Add your name, as they see it.';
  if (!f.allAccounts && f.keys.length === 0) return 'Choose at least one account, or all of them.';
  if (!f.allAccounts && f.keys.length > LIMITS.accounts) return `At most ${LIMITS.accounts} accounts.`;
  if (f.ends && (!f.untilDay || f.untilDay <= indiaDay())) return 'Choose a day after today.';
  return null;
}

function choiceOf(f: Form, names: Map<string, string>, profile: string | null): ShareChoice {
  return {
    label: f.label.trim(),
    ownerName: f.ownerName.trim(),
    level: f.level,
    period: f.period,
    ...(f.period === 'from' ? { from: f.fromMonth } : f.period === 'fy' ? { from: f.fyFrom } : {}),
    notes: f.level === 'entries' && f.notes,
    untilDay: f.ends ? f.untilDay : null,
    accounts: f.allAccounts ? [] : f.keys,
    accountNames: f.allAccounts ? [] : f.keys.map(k => names.get(k) ?? 'Account'),
    ...(profile ? { profile } : {}),
  };
}

/** What they'll see, in words, before it's shared. */
const Consent: React.FC<{ f: Form; names: Map<string, string>; whose: string | null }> = ({ f, names, whose }) => {
  const who = f.label.trim() || 'They';
  const of = whose ? `${whose}'s` : 'your';
  const accounts = f.allAccounts ? `all ${of} accounts` : `${of} ${listText(f.keys.map(k => names.get(k) ?? 'Account'))}`;
  const months = f.period === 'last12' ? 'for the last 12 months' : f.period === 'fy' ? `for ${fyText(f.fyFrom)}` : `from ${monthText(f.fromMonth)} on`;
  const until = f.ends && f.untilDay ? `until ${untilText(f.untilDay).slice('Until '.length)}` : 'until you stop it';
  return (
    <div className="rounded-2xl bg-sand-light/60 border border-sand-ink/10 px-4 py-3 text-[13px] text-premium-charcoal space-y-1.5">
      <p>
        <b>{who}</b> will see <b>{LEVEL_PHRASE[f.level]}</b>{f.level === 'entries' && f.notes ? ' (with notes)' : ''} of {accounts}, {months}, {until}.
      </p>
      <p className="text-muted-taupe">They can read and download it, not change it, and never see account numbers; a file they download stays with them. They need a Wall·ette account. Change or stop it any time; Account and security keeps a record.</p>
    </div>
  );
};

// ── The link ─────────────────────────────────────────────────────────────────

const LinkPanel: React.FC<{ link: string; levelName: string; period: string }> = ({ link, levelName, period }) => {
  const [note, setNote] = useState<string | null>(null);
  const send = async () => {
    const r = await shareInvite(shareLinkMessage({ link, levelName, period }));
    setNote(r === 'copied' ? 'Copied. Paste it in a message.' : r === 'failed' ? "Couldn't open sharing. Copy the link above instead." : null);
  };
  return (
    <div className="space-y-3">
      {/* Without https://, the code stays on one line. */}
      <p className="rounded-2xl bg-zen-bg border border-black/[0.06] px-4 py-3 text-[14px] text-premium-charcoal break-all select-all">{link.replace(/^https:\/\//, '')}</p>
      <button onClick={send} className={primaryButton}>
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">share</span>
        Send the link
      </button>
      <p className="text-[12px] text-muted-taupe">It works for {LINK_DAYS} days, for one person: the first to open it. Send it yourself, in any app.</p>
      {note && <p role="status" className="text-[13px] text-muted-taupe">{note}</p>}
    </div>
  );
};

// ── Share with someone ───────────────────────────────────────────────────────

export const ShareWithSheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const starting = useStartingName();
  const { accounts } = useWallet();
  const { active, activeProfile } = useProfiles();
  const [form, setForm] = useState<Form>(() => formOf(null, starting, []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ link: string } | null>(null);
  const names = useMemo(() => shareAccountNames(form.keys, accounts), [form.keys, accounts]);
  const set = (f: Partial<Form>) => setForm(v => ({ ...v, ...f }));
  const problem = formProblem(form, true);
  const whose = activeProfile?.name ?? null;

  const share = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await makeShare(choiceOf(form, names, active));
      if (!r.ok) { setError(r.message); setBusy(false); return; }
      tick();
      setMade({ link: r.link });
      setBusy(false);
    } catch (e) {
      setError(failed(e));
      setBusy(false);
    }
  };

  if (made) {
    return (
      <Sheet title={`Send ${form.label.trim()} the link`} icon="link" onClose={onClose}>
        <div className="space-y-4">
          <p className="text-[14px] text-muted-taupe">
            Shared. When {form.label.trim()} opens the link with their Wall·ette account, they see {LEVEL_PHRASE[form.level]}. It stays up to date from this device{whose ? `, while ${whose}'s wallet is open` : ''}.
          </p>
          <LinkPanel link={made.link} levelName={LEVEL_NAMES[form.level]} period={form.period === 'fy' ? fyText(form.fyFrom) : form.period === 'from' ? `From ${monthText(form.fromMonth)}` : 'The last 12 months'} />
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet title={whose ? `Share ${whose}'s wallet` : 'Share with someone'} icon="share_reviews" onClose={onClose} busy={busy}>
      <div className="space-y-5">
        <p className="text-[14px] text-muted-taupe">
          Let your CA, an adviser or family see part of your money, to read and download. You choose how much, which accounts and months, and until when.
        </p>
        <ShareFields form={form} set={set} newShare />
        <Consent f={form} names={names} whose={whose} />
        {error && <p role="alert" className="text-[13px] text-rose">{error}</p>}
        <button onClick={share} disabled={busy || !!problem} className={primaryButton}>
          {busy ? 'Sharing…' : 'Share and get a link'}
        </button>
        {problem && !busy && <p className="text-[12px] text-muted-taupe text-center -mt-2">{problem}</p>}
      </div>
    </Sheet>
  );
};

// ── Change, send the link again, stop ────────────────────────────────────────

export const ChangeShareSheet: React.FC<{ share: Share; onClose: () => void; onStop: () => void }> = ({ share, onClose, onStop }) => {
  const { accounts } = useWallet();
  const { keys: byShare } = useShared();
  const { active, profiles } = useProfiles();
  // A share of another wallet than the one open: its accounts stay as they are.
  const otherWallet = (share.profile ?? null) !== (active ?? null);
  const whose = share.profile ? `${profiles.find(p => p.id === share.profile)?.name ?? 'that'}'s` : 'your own';
  const [form, setForm] = useState<Form>(() => formOf(share, share.ownerName, byShare[share.id] ?? []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const names = useMemo(() => shareAccountNames(form.keys, accounts), [form.keys, accounts]);
  const set = (f: Partial<Form>) => { setForm(v => ({ ...v, ...f })); setNote(null); };
  const problem = formProblem(form, false);

  const save = async () => {
    const next = choiceOf(form, names, null);
    const before = formOf(share, share.ownerName, byShare[share.id] ?? []);
    const change: Partial<ShareChoice> = {};
    if (form.level !== share.level) change.level = next.level;
    if (next.notes !== share.notes) change.notes = next.notes;
    if (form.period !== share.period || (form.period === 'from' && form.fromMonth !== before.fromMonth) || (form.period === 'fy' && form.fyFrom !== before.fyFrom)) {
      change.period = next.period;
      if (next.from) change.from = next.from;
    }
    if ((next.untilDay ?? null) !== (share.untilDay ?? null)) change.untilDay = next.untilDay;
    const keysChanged = !otherWallet && (form.allAccounts !== share.allAccounts || (!form.allAccounts && [...form.keys].sort().join('|') !== [...(byShare[share.id] ?? [])].sort().join('|')));
    if (keysChanged) { change.accounts = next.accounts; change.accountNames = next.accountNames; }
    if (Object.keys(change).length === 0) { onClose(); return; }
    setBusy(true);
    setError(null);
    const r = await changeShare(share.id, change);
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    tick();
    setNote(r.removed ? `Saved. What ${share.viewerName ?? share.label} no longer sees is deleted.` : 'Saved.');
  };

  return (
    <Sheet title={`Sharing with ${share.viewerName ?? share.label}`} icon="tune" onClose={onClose} busy={busy}>
      <div className="space-y-5">
        <ShareFields form={form} set={set} newShare={false} accountsFixed={otherWallet ? { text: accountsText(share), whose } : undefined} />
        {!otherWallet && <Consent f={{ ...form, label: share.viewerName ?? share.label }} names={names} whose={null} />}
        {error && <p role="alert" className="text-[13px] text-rose">{error}</p>}
        {note && <p role="status" className="text-[13px] text-sage font-semibold">{note}</p>}
        <button onClick={save} disabled={busy || !!problem} className={primaryButton}>{busy ? 'Saving…' : 'Save changes'}</button>
        {problem && !busy && <p className="text-[12px] text-muted-taupe text-center -mt-2">{problem}</p>}
        <button onClick={onStop} disabled={busy} className="w-full text-rose font-semibold py-3 rounded-2xl border border-rose/30 active:scale-[0.98] transition-all">
          Stop sharing
        </button>
      </div>
    </Sheet>
  );
};

export const LinkAgainSheet: React.FC<{ share: Share; onClose: () => void }> = ({ share, onClose }) => {
  const [link, setLink] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    relinkShare(share.id).then(r => {
      if (!live) return;
      if (r.ok) setLink(r.link); else setNote(r.message);
    });
    return () => { live = false; };
  }, [share.id]);
  return (
    <Sheet title={`The link for ${share.label}`} icon="link" onClose={onClose}>
      {link ? <LinkPanel link={link} levelName={LEVEL_NAMES[share.level]} period={periodText(share)} />
        : note ? <p role="status" className="text-[14px] text-premium-charcoal">{note}</p>
        : <p className="text-[14px] text-muted-taupe" aria-live="polite">Getting the link…</p>}
    </Sheet>
  );
};

/** Stopping a share: its owner stops sharing, or the person it's for stops seeing it. */
export const StopShareSheet: React.FC<{ share: Share; mine: boolean; onClose: () => void; onStopped: () => void }> = ({ share, mine, onClose, onStopped }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = share.viewerName ?? share.label;
  const go = async () => {
    setBusy(true);
    setError(null);
    const r = await stopShare(share.id);
    if (!r.ok) { setError(r.message); setBusy(false); return; }
    tick();
    onStopped();
  };
  return (
    <Sheet title={mine ? 'Stop sharing?' : 'Stop seeing it?'} icon="link_off" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        <p className="text-[14px] text-premium-charcoal">
          {mine
            ? `${share.viewerName ? `${who} stops seeing your money now.` : `The link to ${share.label} stops working.`} What they could see, and their questions, are deleted. To share again, you send a new link.`
            : `${share.ownerName}'s money goes from here, with your questions. ${share.ownerName} sees that you stopped. To see it again, they send you a new link.`}
        </p>
        {error && <p role="alert" className="text-[13px] text-rose">{error}</p>}
        <button onClick={go} disabled={busy} className="w-full bg-rose text-white py-3.5 rounded-2xl font-semibold shadow-soft active:scale-[0.98] transition-all disabled:opacity-50">
          {busy ? 'Stopping…' : mine ? 'Stop sharing' : 'Stop seeing it'}
        </button>
        <button onClick={onClose} disabled={busy} className={secondaryButton}>Keep it</button>
      </div>
    </Sheet>
  );
};

// ── Questions about entries (owner) ──────────────────────────────────────────

const QuestionRow: React.FC<{ shareId: string; q: ShareQuestion; asker: string }> = ({ shareId, q, asker }) => {
  const id = useId();
  const [answer, setAnswer] = useState(q.answer ?? '');
  const [editing, setEditing] = useState(!q.answer);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await answerQuestion(db, shareId, q.id, answer, new Date().toISOString());
      tick();
      setEditing(false);
    } catch (e) { setError(failed(e)); }
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true);
    try { await deleteQuestion(db, shareId, q.id); } catch (e) { setError(failed(e)); setBusy(false); }
  };
  return (
    <li className="rounded-2xl border border-black/[0.06] bg-zen-bg px-4 py-3 space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-semibold text-premium-charcoal truncate">{q.entry.p}</p>
        <p className="text-[13px] font-semibold text-premium-charcoal shrink-0">{money(q.entry.a)}</p>
      </div>
      <p className="text-[12px] text-muted-taupe -mt-1">{dayLabel(q.entry.d)} · {asker} asked {onDay(localDay(new Date(q.askedAt)))}</p>
      <p className="text-[14px] text-premium-charcoal">"{q.text}"</p>
      {editing ? (
        <div className="space-y-2">
          <label htmlFor={`${id}-a`} className="sr-only">Your answer</label>
          <textarea id={`${id}-a`} value={answer} onChange={e => setAnswer(e.target.value)} maxLength={LIMITS.answer} rows={2} placeholder="Your answer" className={`${fieldClass} bg-white`} />
          <button onClick={send} disabled={busy || !answer.trim()} className={primaryButton}>{busy ? 'Sending…' : 'Answer'}</button>
        </div>
      ) : (
        <div className="flex items-start gap-2">
          <span className="material-symbols-outlined text-sage text-[18px] mt-0.5" aria-hidden="true">reply</span>
          <p className="text-[14px] text-premium-charcoal flex-1">{q.answer}</p>
          <button onClick={() => setEditing(true)} className="text-[12px] font-semibold text-sage shrink-0">Change</button>
        </div>
      )}
      {error && <p role="alert" className="text-[12px] text-rose">{error}</p>}
      <button onClick={remove} disabled={busy} className="text-[12px] font-semibold text-muted-taupe hover:text-rose">Delete the question</button>
    </li>
  );
};

export const QuestionsSheet: React.FC<{ share: Share; questions: ShareQuestion[]; onClose: () => void }> = ({ share, questions, onClose }) => {
  const asker = share.viewerName ?? share.label;
  const open = questions.filter(q => !q.answer);
  const answered = questions.filter(q => q.answer);
  return (
    <Sheet title={`${asker}'s questions`} icon="forum" onClose={onClose}>
      <div className="space-y-4">
        {questions.length === 0 && <p className="text-[14px] text-muted-taupe">No questions. {asker} can ask about any entry they see, and you answer here.</p>}
        {open.length > 0 && (
          <ul className="space-y-2" aria-label="Waiting for your answer">
            {open.map(q => <QuestionRow key={q.id} shareId={share.id} q={q} asker={asker} />)}
          </ul>
        )}
        {answered.length > 0 && (
          <>
            <p className="text-[10px] uppercase tracking-widest text-muted-taupe font-bold">Answered</p>
            <ul className="space-y-2">
              {answered.map(q => <QuestionRow key={q.id} shareId={share.id} q={q} asker={asker} />)}
            </ul>
          </>
        )}
      </div>
    </Sheet>
  );
};

// ── Opening a link ───────────────────────────────────────────────────────────

export const OpenShareSheet: React.FC<{ code: string; onOpened: (shareId: string) => void; onDone: () => void }> = ({ code, onOpened, onDone }) => {
  const starting = useStartingName();
  const id = useId();
  const [peek, setPeek] = useState<SharePeek | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [name, setName] = useState(starting);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    peekShare(code).then(r => {
      if (!live) return;
      if (r.ok) setPeek(r); else setRefusal(r.message);
    });
    return () => { live = false; };
  }, [code]);

  const close = () => { clearPendingShare(); onDone(); };
  const open = async () => {
    setBusy(true);
    const r = await openShare(code, name);
    if (r.ok) { tick(); clearPendingShare(); onOpened(r.shareId); return; }
    setRefusal(r.message);
    setBusy(false);
  };

  const blocked = refusal ?? (peek?.own ? "That's your own sharing link. Send it to the person you're sharing with." : peek?.taken ? 'Someone else has already opened this link. Ask for a new one.' : null);
  return (
    <Sheet title={peek ? 'Shared with you' : 'A sharing link'} icon="share_reviews" onClose={close} busy={busy}>
      {!peek && !refusal && <p className="text-[14px] text-muted-taupe" aria-live="polite">Opening the link…</p>}
      {blocked && (
        <div className="space-y-4">
          <p role="alert" className="text-[14px] text-premium-charcoal">{blocked}</p>
          <button onClick={close} className={secondaryButton}>Close</button>
        </div>
      )}
      {peek && !blocked && peek.already && (
        <div className="space-y-4">
          <p className="text-[14px] text-premium-charcoal">You see {peek.ownerName}'s money already.</p>
          <button onClick={() => { clearPendingShare(); onOpened(peek.shareId); }} className={primaryButton}>Open it</button>
        </div>
      )}
      {peek && !blocked && !peek.already && (
        <div className="space-y-4">
          <p className="text-[15px] text-premium-charcoal"><b>{peek.ownerName}</b> shares their money with you:</p>
          <dl className="rounded-2xl bg-zen-bg border border-black/[0.06] px-4 py-3 text-[14px] space-y-2">
            {[
              ['How much', `${peek.levelName}${peek.notes ? ', with notes' : ''}`],
              ['Accounts', peek.accounts],
              ['Months', peek.period],
              ['Until', peek.until === 'Until you stop it' ? `${peek.ownerName} stops it` : peek.until],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-muted-taupe shrink-0">{k}</dt>
                <dd className="text-premium-charcoal font-semibold text-right">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-[13px] text-muted-taupe">{LEVEL_DETAIL[peek.level]} You can read and download it, and ask about an entry; you can't change anything.</p>
          <div>
            <Label htmlFor={`${id}-me`}>Your name, as {peek.ownerName} sees it</Label>
            <input id={`${id}-me`} value={name} onChange={e => setName(e.target.value)} maxLength={40} className={fieldClass} />
          </div>
          <button onClick={open} disabled={busy || !name.trim()} className={primaryButton}>
            {busy ? 'Opening…' : `See ${peek.ownerName}'s money`}
          </button>
        </div>
      )}
    </Sheet>
  );
};
