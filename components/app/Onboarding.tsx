import React, { useEffect, useState } from 'react';
import { SPLIT_NAME } from '../../utils/platform';
import { useAuth } from '../../context/AuthContext';
import { useWallet } from '../../context/WalletContext';
import { Mascot, Wordmark, type MascotPose } from '../ui/Brand';
import Garden from '../ui/Garden';
import { Label, pageFieldClass, primaryButton, secondaryButton } from '../hub/common';
import { AddAccountSheet, AmountField, useAccountPlaces } from '../home/AccountSheets';
import CurrencySelector from '../account/CurrencySelector';
import { usePlan } from '../../services/plan';
import { opens } from '../../services/planRules';
import TwoFactorSheet from '../account/TwoFactorSheet';
import { CASH_KEY } from '../../services/accounts';
import { isTotpEnrolled } from '../../services/mfa';
import {
  BUDGET_STARTERS, ONBOARDING_VERSION, STEPS, startingName,
  type FirstStop, type StepId,
} from '../../services/onboarding';
import { authenticateBiometric, isBiometricAvailable, isBiometricEnabled, isNative, setBiometricEnabled } from '../../utils/biometric';
import { readerSupported } from '../../services/paymentAlertsBridge';
import { lockAfterChip, lockAfterChoices, lockAfterSeconds, lockAfterWords, setLockAfterSeconds } from '../../utils/lockAfter';
import { personal } from '../../services/thisComputer';
import { toBase } from '../../utils/currencyUtils';
import { ordinal } from '../../utils/dates';
import { useBackHandler } from '../../utils/backStack';
import { tick } from '../../utils/haptics';

/**
 * Set-up for new members (from 1.8.0; services/onboarding.ts): eight short
 * steps, each with Skip, Back on the arrow and Android's back button. What
 * each step sets is saved when it's left forwards; skipping saves nothing.
 * It ends on the choice made in "Bring it in", or Home, where a Getting
 * started list keeps what was skipped.
 */

const POSE: Record<StepId, MascotPose> = {
  welcome: 'welcome', you: 'encourage', money: 'think', bring: 'review',
  month: 'think', safe: 'encourage', friends: 'celebrate', done: 'celebrate',
};

const stepKey = (uid: string) => `wallette_setupStep_${uid}`;
const readStep = (uid: string): StepId => {
  try {
    const s = personal().getItem(stepKey(uid));
    return (STEPS as readonly string[]).includes(s ?? '') ? (s as StepId) : 'welcome';
  } catch { return 'welcome'; }
};
const writeStep = (uid: string, step: StepId | null) => {
  try { if (step) personal().setItem(stepKey(uid), step); else personal().removeItem(stepKey(uid)); } catch { /* non-fatal */ }
};

const MAX_BUDGETS = 3;

const Onboarding: React.FC<{ onFinish: (stop: FirstStop | 'hub' | 'family') => void }> = ({ onFinish }) => {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const {
    profileName, setProfileName, accounts, budgetPlan, saveBudgetPlan, setSavingsGoal, setPayDay, payDay, saveOnboarding, shownRate,
  } = useWallet();
  const { places } = useAccountPlaces();
  const currencyOpen = opens(usePlan().access, 'display-currency');

  const [step, setStep] = useState<StepId>(() => readStep(uid));
  useEffect(() => { if (uid) writeStep(uid, step); }, [uid, step]);
  const index = STEPS.indexOf(step);

  // What the steps hold until they're left forwards.
  const [name, setName] = useState(() => startingName(profileName, user?.displayName, user?.email));
  const [adding, setAdding] = useState<null | 'bank' | 'cash'>(null);
  const [first, setFirst] = useState<FirstStop>('import');
  const [goal, setGoal] = useState('');
  const [budgets, setBudgets] = useState<{ category: string; amount: string }[]>([]);
  const [day, setDay] = useState<string>(payDay ? String(payDay) : '');
  const [bioSupported, setBioSupported] = useState(false);
  const [bioOn, setBioOn] = useState(() => (uid ? isBiometricEnabled(uid) : false));
  const [lockAfter, setLockAfter] = useState(() => (uid ? lockAfterSeconds(uid) : 0));
  const [twoFactorOpen, setTwoFactorOpen] = useState(false);
  const [twoFactorOn, setTwoFactorOn] = useState(() => (user ? isTotpEnrolled(user) : false));
  const [withFriends, setWithFriends] = useState(false);
  const [withFamily, setWithFamily] = useState(false);

  useEffect(() => {
    let live = true;
    if (isNative()) void isBiometricAvailable().then(ok => { if (live) setBioSupported(ok); });
    return () => { live = false; };
  }, []);

  const go = (to: StepId) => { tick(); setStep(to); window.scrollTo?.(0, 0); document.getElementById('setup-top')?.scrollIntoView?.({ block: 'start' }); };
  const back = () => { if (index > 0) go(STEPS[index - 1]); };
  const skip = () => go(STEPS[Math.min(index + 1, STEPS.length - 1)]);
  useBackHandler(true, back);

  const finish = (stop: FirstStop | 'hub' | 'family') => {
    saveOnboarding({ version: ONBOARDING_VERSION, done: true, at: new Date().toISOString() });
    if (uid) writeStep(uid, null);
    onFinish(stop);
  };

  // Leaving a step forwards: save what it set.
  const next = () => {
    if (step === 'you' && name.trim() && name.trim() !== profileName) setProfileName(name);
    if (step === 'month') {
      const g = parseFloat(goal);
      if (g > 0) setSavingsGoal(toBase(g, shownRate));
      // Limits by group, into the budget plan (Vault › Budget, 1.15.0).
      const lines = { ...budgetPlan.lines };
      for (const b of budgets) {
        const a = parseFloat(b.amount);
        if (a > 0) lines[b.category] = { ...(lines[b.category] ?? {}), limit: toBase(a, shownRate) };
      }
      if (budgets.some(b => parseFloat(b.amount) > 0)) saveBudgetPlan({ ...budgetPlan, lines });
      const d = parseInt(day, 10);
      if (d >= 1 && d <= 31) setPayDay(d);
    }
    go(STEPS[index + 1]);
  };

  const toggleBudget = (category: string) => {
    tick();
    setBudgets(list => list.some(b => b.category === category)
      ? list.filter(b => b.category !== category)
      : list.length >= MAX_BUDGETS ? list : [...list, { category, amount: '' }]);
  };

  const turnOnBiometric = async () => {
    if (!uid) return;
    if (bioOn) { setBiometricEnabled(uid, false); setBioOn(false); return; }
    const ok = await authenticateBiometric('Confirm to unlock Wall·ette with your fingerprint or face');
    if (ok) { setBiometricEnabled(uid, true); setBioOn(true); }
  };
  const chooseLockAfter = (seconds: number) => {
    if (!uid) return;
    tick();
    setLockAfterSeconds(uid, seconds);
    setLockAfter(lockAfterSeconds(uid));
  };

  const firstName = (profileName || name).trim().split(' ')[0] ?? '';
  const hasCash = !!accounts[CASH_KEY];

  // ── Each step ─────────────────────────────────────────────────────────────
  const view = ((): { title: string; lead: string; body: React.ReactNode; cta?: string } => {
    switch (step) {
      case 'welcome':
        return {
          title: 'Welcome to Wall·ette',
          lead: 'See where your money goes, plan your month and split costs with friends. A few questions and it’s ready.',
          body: (
            <ul className="space-y-3">
              {[
                [isNative() ? 'smartphone' : 'devices', `Statements are read on your ${isNative() ? 'phone' : 'device'}`, 'The file never leaves it, and no AI reads it.'],
                ['key_off', 'No bank login', 'Wall·ette never asks for your banking password, PIN or OTP.'],
                ['block', 'No ads', 'Your data is yours: never sold, never used for ads.'],
              ].map(([icon, title, text]) => (
                <li key={title} className="flex items-start gap-3 bg-white rounded-2xl px-4 py-3.5 shadow-soft border border-black/[0.02]">
                  <span className="w-9 h-9 rounded-xl bg-sage-light text-sage flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{icon}</span>
                  </span>
                  <span>
                    <span className="block text-[14px] font-semibold text-premium-charcoal">{title}</span>
                    <span className="block text-[12px] text-muted-taupe leading-relaxed">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
          ),
          cta: 'Set up Wall·ette',
        };
      case 'you':
        return {
          title: 'What should we call you?',
          lead: 'Friends see this name when you split costs.',
          body: (
            <div className="space-y-5">
              <div>
                <Label htmlFor="setup-name">Your name</Label>
                <input id="setup-name" value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="name" placeholder="Your name" className={pageFieldClass} />
              </div>
              {/* Another display currency is Essential's: no plans in set-up. */}
              {currencyOpen && (
                <div>
                  <Label>Show amounts in</Label>
                  <CurrencySelector variant="field" />
                  <p className="text-[12px] text-muted-taupe mt-1.5">Your entries stay in rupees; this only changes how they’re shown.</p>
                </div>
              )}
            </div>
          ),
        };
      case 'money':
        return {
          title: 'Where’s your money?',
          lead: 'Add your bank accounts, and Cash if you use it, so Home shows what each holds. A statement you import later joins its account.',
          body: (
            <div className="space-y-3">
              {places.length > 0 && (
                <ul className="bg-white rounded-2xl shadow-soft border border-black/[0.02] divide-y divide-black/[0.04] overflow-hidden">
                  {places.map(p => (
                    <li key={p.key} className="flex items-center gap-3 px-4 py-3">
                      <span className="material-symbols-outlined text-sage text-[20px]" aria-hidden="true">{p.key === CASH_KEY ? 'payments' : 'account_balance'}</span>
                      <span className="flex-1 min-w-0 text-[14px] font-semibold text-premium-charcoal truncate">{p.label}</span>
                      <span className="material-symbols-outlined text-sage text-[20px]" aria-label="Added">check_circle</span>
                    </li>
                  ))}
                </ul>
              )}
              <button className={secondaryButton} onClick={() => setAdding('bank')}>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">account_balance</span>
                {places.some(p => p.key !== CASH_KEY) ? 'Add another bank account' : 'Add a bank account'}
              </button>
              {!hasCash && (
                <button className={secondaryButton} onClick={() => setAdding('cash')}>
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">payments</span>
                  Add Cash
                </button>
              )}
              <p className="text-[12px] text-muted-taupe leading-relaxed px-1">
                You need only the bank and the last four digits of the account number. Wall·ette never connects to your bank.
              </p>
            </div>
          ),
        };
      case 'bring': {
        const choices: { id: FirstStop; icon: string; title: string; text: string }[] = [
          { id: 'import', icon: 'upload_file', title: 'Import a statement', text: 'A PDF or Excel statement from your bank’s app or net banking. Months of entries at once.' },
          ...(readerSupported() ? [{ id: 'payments' as const, icon: 'notifications_active', title: 'Payments from your apps', text: 'Wall·ette adds payments from Google Pay, PhonePe, Paytm and your bank’s notifications, once you allow it.' }] : []),
          { id: 'entry', icon: 'edit_note', title: 'Add them myself', text: 'Type each payment as it happens. Good for cash.' },
        ];
        return {
          title: 'Bring in your money',
          lead: 'Pick where to start; this opens when set-up ends. You can use all three later.',
          body: (
            <div role="radiogroup" aria-label="Where to start" className="space-y-2.5">
              {choices.map(c => {
                const on = first === c.id;
                return (
                  <button
                    key={c.id}
                    role="radio"
                    aria-checked={on}
                    onClick={() => { tick(); setFirst(c.id); }}
                    className={`w-full text-left flex items-start gap-3 rounded-2xl px-4 py-3.5 border transition-all ${on ? 'bg-sage-light/60 border-sage' : 'bg-white border-black/[0.04] shadow-soft'}`}
                  >
                    <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${on ? 'bg-sage text-white' : 'bg-zen-bg text-sage'}`}>
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{c.icon}</span>
                    </span>
                    <span className="flex-1">
                      <span className="block text-[14px] font-semibold text-premium-charcoal">{c.title}</span>
                      <span className="block text-[12px] text-muted-taupe leading-relaxed">{c.text}</span>
                    </span>
                    <span className={`material-symbols-outlined text-[20px] mt-2 ${on ? 'text-sage icon-fill' : 'text-muted-taupe/40'}`} aria-hidden="true">{on ? 'radio_button_checked' : 'radio_button_unchecked'}</span>
                  </button>
                );
              })}
            </div>
          ),
        };
      }
      case 'month':
        return {
          title: 'Plan your month',
          lead: 'A savings goal, a budget or two, and when your pay comes. Change any of it later in Vault › Budget.',
          body: (
            <div className="space-y-5">
              <div>
                <Label htmlFor="setup-goal">Save each month</Label>
                <AmountField id="setup-goal" value={goal} onChange={setGoal} onPage />
              </div>
              <div>
                <Label>Budgets, up to three</Label>
                <div className="flex flex-wrap gap-1.5">
                  {BUDGET_STARTERS.map(c => {
                    const on = budgets.some(b => b.category === c.key);
                    const full = !on && budgets.length >= MAX_BUDGETS;
                    return (
                      <button
                        key={c.key}
                        aria-pressed={on}
                        disabled={full}
                        onClick={() => toggleBudget(c.key)}
                        className={`px-3 py-1.5 rounded-xl text-[12px] font-medium border transition-all disabled:opacity-40 ${on ? 'bg-sage text-white border-sage' : 'bg-white text-premium-charcoal border-black/[0.06]'}`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
                {budgets.length > 0 && (
                  <div className="mt-3 space-y-2.5">
                    {budgets.map((b, i) => (
                      <div key={b.category} className="flex items-center gap-3">
                        <label htmlFor={`setup-budget-${i}`} className="w-28 shrink-0 text-[13px] font-semibold text-premium-charcoal truncate">{BUDGET_STARTERS.find(c => c.key === b.category)?.label ?? b.category}</label>
                        <div className="flex-1">
                          <AmountField id={`setup-budget-${i}`} value={b.amount} onChange={v => setBudgets(list => list.map(x => (x.category === b.category ? { ...x, amount: v } : x)))} onPage />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <Label htmlFor="setup-payday">Your pay day</Label>
                <select id="setup-payday" value={day} onChange={e => setDay(e.target.value)} className={pageFieldClass}>
                  <option value="">I’m not sure</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map(d => <option key={d} value={d}>The {ordinal(d)} of the month</option>)}
                </select>
                <p className="text-[12px] text-muted-taupe mt-1.5">Left to spend counts from pay day to pay day, until it sees your pay in your entries.</p>
              </div>
            </div>
          ),
        };
      case 'safe':
        return {
          title: 'Keep it safe',
          lead: isNative() ? 'Lock Wall·ette when you leave it, and add a second step when you sign in.' : 'Add a second step when you sign in.',
          body: (
            <div className="space-y-4">
              {isNative() && (
                <div className="bg-white rounded-2xl shadow-soft border border-black/[0.02] px-4 py-4 space-y-4">
                  {bioSupported && (
                    <button onClick={() => { void turnOnBiometric(); }} className="w-full flex items-center gap-3 text-left" role="switch" aria-checked={bioOn}>
                      <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">fingerprint</span>
                      <span className="flex-1">
                        <span className="block text-[14px] font-semibold text-premium-charcoal">Unlock with fingerprint or face</span>
                        <span className="block text-[12px] text-muted-taupe">Your password still works too.</span>
                      </span>
                      <span className={`w-11 h-6 rounded-full p-0.5 transition-colors ${bioOn ? 'bg-sage' : 'bg-premium-charcoal/15'}`} aria-hidden="true">
                        <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${bioOn ? 'translate-x-5' : ''}`} />
                      </span>
                    </button>
                  )}
                  <div>
                    <p className="text-[14px] font-semibold text-premium-charcoal">Lock when I leave</p>
                    <p className="text-[12px] text-muted-taupe mb-2.5">{lockAfter <= 0 ? 'Straight away.' : `After ${lockAfterWords(lockAfter)} away.`}</p>
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Lock when I leave">
                      {lockAfterChoices().map(sec => (
                        <button
                          key={sec}
                          role="radio"
                          aria-checked={sec === lockAfter}
                          aria-label={lockAfterWords(sec)}
                          onClick={() => chooseLockAfter(sec)}
                          className={`px-3 py-1.5 rounded-xl text-[12px] font-semibold border ${sec === lockAfter ? 'bg-sage text-white border-sage' : 'bg-zen-bg text-premium-charcoal border-transparent'}`}
                        >
                          {lockAfterChip(sec)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              <button onClick={() => setTwoFactorOpen(true)} className="w-full flex items-center gap-3 text-left bg-white rounded-2xl shadow-soft border border-black/[0.02] px-4 py-4">
                <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">verified_user</span>
                <span className="flex-1">
                  <span className="block text-[14px] font-semibold text-premium-charcoal">Two-factor sign-in</span>
                  <span className="block text-[12px] text-muted-taupe">{twoFactorOn ? 'On: a code from your authenticator app when you sign in.' : 'A code from an authenticator app, like Google Authenticator, when you sign in.'}</span>
                </span>
                <span className={`text-[12px] font-semibold px-2.5 py-1 rounded-full ${twoFactorOn ? 'bg-sage-light text-sage' : 'bg-zen-bg text-premium-charcoal'}`}>{twoFactorOn ? 'On' : 'Set up'}</span>
              </button>
            </div>
          ),
        };
      case 'friends':
        return {
          title: 'Family and friends',
          lead: `See your household’s money together in Family, or split a trip, a flat or a dinner with friends in ${SPLIT_NAME}. Both work with a link you send.`,
          body: (
            <div className="space-y-3">
              <button
                role="checkbox"
                aria-checked={withFamily}
                onClick={() => { tick(); setWithFamily(v => !v); }}
                className={`w-full text-left flex items-center gap-3 rounded-2xl px-4 py-3.5 border transition-all ${withFamily ? 'bg-sage-light/60 border-sage' : 'bg-white border-black/[0.04] shadow-soft'}`}
              >
                <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">family_restroom</span>
                <span className="flex-1">
                  <span className="block text-[14px] font-semibold text-premium-charcoal">I’ll start a family</span>
                  <span className="block text-[12px] text-muted-taupe">Each of you chooses what to share. Family opens when set-up ends.</span>
                </span>
                <span className={`material-symbols-outlined text-[22px] ${withFamily ? 'text-sage icon-fill' : 'text-muted-taupe/40'}`} aria-hidden="true">{withFamily ? 'check_box' : 'check_box_outline_blank'}</span>
              </button>
              <button
                role="checkbox"
                aria-checked={withFriends}
                onClick={() => { tick(); setWithFriends(v => !v); }}
                className={`w-full text-left flex items-center gap-3 rounded-2xl px-4 py-3.5 border transition-all ${withFriends ? 'bg-sage-light/60 border-sage' : 'bg-white border-black/[0.04] shadow-soft'}`}
              >
                <span className="material-symbols-outlined text-sage text-[22px]" aria-hidden="true">group_add</span>
                <span className="flex-1">
                  <span className="block text-[14px] font-semibold text-premium-charcoal">I’ll start a group</span>
                  <span className="block text-[12px] text-muted-taupe">{SPLIT_NAME} opens with the rest when set-up ends.</span>
                </span>
                <span className={`material-symbols-outlined text-[22px] ${withFriends ? 'text-sage icon-fill' : 'text-muted-taupe/40'}`} aria-hidden="true">{withFriends ? 'check_box' : 'check_box_outline_blank'}</span>
              </button>
              <p className="text-[12px] text-muted-taupe leading-relaxed px-1">
                Joining someone’s family? Open the link they sent on this phone. Money you send family stays out of your spending, and Pulse shows it.
              </p>
            </div>
          ),
        };
      case 'done':
      default:
        return {
          title: firstName ? `You’re all set, ${firstName}` : 'You’re all set',
          lead: 'Home keeps a short list of anything you skipped.',
          body: null,
        };
    }
  })();

  const FIRST_LABEL: Record<FirstStop, string> = {
    import: 'Import a statement', payments: 'Turn on payments from your apps', entry: 'Add your first entry', home: 'Go to Home',
  };

  return (
    <div className="fixed inset-0 z-[90] bg-zen-bg overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <Garden />
      <div id="setup-top" className="relative w-full max-w-[430px] mx-auto min-h-full flex flex-col md:justify-center px-6 pt-[calc(var(--sat)_+_14px)] pb-[calc(var(--sab)_+_20px)]">
        {/* Back, where you are, Skip */}
        <div className="grid grid-cols-[88px_1fr_88px] items-center h-11">
          {index > 0 && step !== 'done' ? (
            <button onClick={back} className="w-10 h-10 -ml-2 flex items-center justify-center rounded-full text-premium-charcoal hover:bg-white/70" aria-label="Back">
              <span className="material-symbols-outlined text-[24px]" aria-hidden="true">arrow_back</span>
            </button>
          ) : <span />}
          <ol className="flex items-center justify-center gap-1.5" aria-label={`Step ${index + 1} of ${STEPS.length}`}>
            {STEPS.map((s, i) => (
              <li key={s} className={`h-1.5 rounded-full transition-all ${i === index ? 'w-5 bg-sage' : i < index ? 'w-1.5 bg-sage/60' : 'w-1.5 bg-premium-charcoal/25'}`} />
            ))}
          </ol>
          {step === 'welcome' ? (
            <button onClick={() => finish('home')} className="justify-self-end text-[13px] font-semibold text-muted-taupe px-1 py-2">Skip set-up</button>
          ) : step !== 'done' ? (
            <button onClick={skip} className="justify-self-end text-[13px] font-semibold text-muted-taupe px-1 py-2">Skip</button>
          ) : <span />}
        </div>

        <div className="flex-1 md:flex-none pt-4">
          <div className="flex flex-col items-center text-center">
            <Mascot pose={POSE[step]} height={step === 'welcome' || step === 'done' ? 120 : 84} />
            {step === 'welcome' && <Wordmark height={30} className="mt-4" />}
            <h1 id="setup-title" className={`font-display font-bold text-premium-charcoal leading-tight ${step === 'welcome' ? 'sr-only' : 'text-[24px] mt-4'}`}>{view.title}</h1>
            <p className="text-[14px] text-muted-taupe leading-relaxed mt-2 max-w-[340px]">{view.lead}</p>
          </div>
          {view.body && <div className="mt-6">{view.body}</div>}
        </div>

        <div className="pt-6 space-y-2.5">
          {step === 'done' ? (
            <>
              <button className={primaryButton} onClick={() => finish(first)}>{FIRST_LABEL[first]}</button>
              {withFamily && <button className={secondaryButton} onClick={() => finish('family')}>Start your family</button>}
              {withFriends && <button className={secondaryButton} onClick={() => finish('hub')}>Start a group in {SPLIT_NAME}</button>}
              {first !== 'home' && <button className="w-full py-3 text-[14px] font-semibold text-sage" onClick={() => finish('home')}>Go to Home</button>}
            </>
          ) : (
            <button className={primaryButton} onClick={next}>{view.cta ?? 'Continue'}</button>
          )}
        </div>
      </div>

      {adding && <AddAccountSheet cash={adding === 'cash'} onClose={() => setAdding(null)} />}
      {twoFactorOpen && <TwoFactorSheet onClose={() => setTwoFactorOpen(false)} onChange={on => setTwoFactorOn(on)} />}
    </div>
  );
};

export default Onboarding;
