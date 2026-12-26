import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { EmailAuthProvider, reauthenticateWithCredential, type MultiFactorResolver } from 'firebase/auth';
import { useAuth } from '../../context/AuthContext';
import { Sheet, fieldClass, primaryButton, secondaryButton, Label } from '../hub/common';
import { GoogleButton } from '../ui/GoogleButton';
import { AppleButton } from '../ui/AppleButton';
import { useSignInWindow } from '../app/useSignInWindow';
import {
  emailChecked, finishTotpEnrollment, isMfaRequiredError, isRecentLoginError, isTotpEnrolled,
  isUnverifiedEmailError, mfaErrorMessage, mfaResolverFromError, needsEmailCheck, resolveTotpSignIn,
  sendEmailCheck, startTotpEnrollment, unenrollTotp, type TotpEnrollmentStart,
} from '../../services/mfa';
import { googleErrorMessage, hasPassword, isGoogleCancel, reauthenticateWithGoogle, signsInWithGoogle } from '../../services/googleSignIn';
import { appleErrorMessage, appleSignInAvailable, isAppleCancel, reauthenticateWithApple, signsInWithApple } from '../../services/appleSignIn';
import { SUPPORT_EMAIL } from '../../utils/site';
import { log } from '../../utils/log';

/**
 * Two-factor sign-in, from Self → Account and security and onboarding.
 * Off: what it is, then a confirmed email (Firebase asks for one), a recent
 * sign-in if Firebase wants it, the key for an authenticator app, and the
 * first code. On: how to turn it off, which asks who you are again,
 * code included.
 */
type Step = 'about' | 'email' | 'confirm' | 'scan' | 'done' | 'on' | 'off';
type After = 'enrol' | 'turnOff';

const RESEND_AFTER_MS = 30_000;

// "ABCD EFGH IJKL MNOP" per line: the key in fours, easier to type into a second device.
const inFours = (key: string): string =>
  (key.match(/.{1,16}/g) ?? []).map(line => line.replace(/(.{4})(?=.)/g, '$1 ')).join('\n');

// A phone, where the QR code can't be scanned by the same phone.
const onPhone = (): boolean =>
  typeof navigator !== 'undefined' && /android|iphone|ipad|mobile/i.test(navigator.userAgent);

const codeField = (value: string, set: (v: string) => void, id: string) => (
  <input
    id={id}
    type="text"
    inputMode="numeric"
    autoComplete="one-time-code"
    enterKeyHint="done"
    maxLength={6}
    value={value}
    onChange={e => set(e.target.value.replace(/\D/g, '').slice(0, 6))}
    className="w-full text-center bg-zen-bg rounded-2xl px-5 py-3.5 text-premium-charcoal text-xl tracking-[0.5em] font-mono outline-none focus:ring-2 focus:ring-sage/30 placeholder:tracking-normal placeholder:font-sans placeholder:text-base"
    placeholder="6-digit code"
    autoFocus
  />
);

const TwoFactorSheet: React.FC<{ onClose: () => void; onChange?: (on: boolean) => void }> = ({ onClose, onChange }) => {
  const { user } = useAuth();
  const [step, setStep] = useState<Step>(() => (user && isTotpEnrolled(user) ? 'on' : 'about'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Confirm it's you
  const [after, setAfter] = useState<After>('enrol');
  const [password, setPassword] = useState('');
  const [resolver, setResolver] = useState<MultiFactorResolver | null>(null);
  const [code, setCode] = useState('');

  // The email check
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!sentAt) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [sentAt]);

  // The key
  const [enrolment, setEnrolment] = useState<TotpEnrollmentStart | null>(null);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);

  // How they confirm it's them: their password, or for an account made with
  // Apple or Google, that sign-in (Apple's where the phone offers it).
  const confirmVia: 'password' | 'apple' | 'google' =
    hasPassword(user) ? 'password'
    : signsInWithApple(user) && appleSignInAvailable() ? 'apple'
    : signsInWithGoogle(user) ? 'google'
    : 'password';
  useSignInWindow(step === 'confirm' && confirmVia !== 'password');

  if (!user) return null;

  const fail = (e: unknown) => {
    log.warn('Two-factor:', (e as { code?: string })?.code);
    setError(mfaErrorMessage(e));
  };

  const askWhoYouAre = (next: After) => {
    setAfter(next); setPassword(''); setResolver(null); setCode(''); setError('');
    setStep('confirm');
  };

  // The key for the authenticator app, or what has to come first.
  const startEnrolment = async () => {
    setBusy(true); setError('');
    try {
      const start = await startTotpEnrollment(user);
      setEnrolment(start);
      setCode('');
      try {
        setQr(await QRCode.toDataURL(start.uri, { width: 220, margin: 1, color: { dark: '#282C20', light: '#FFFFFF' } }));
      } catch { setQr(''); /* the key below is enough */ }
      setStep('scan');
    } catch (e) {
      if (isUnverifiedEmailError(e)) setStep('email');
      else if (isRecentLoginError(e)) askWhoYouAre('enrol');
      else fail(e);
    } finally {
      setBusy(false);
    }
  };

  const begin = () => {
    setError('');
    if (needsEmailCheck(user)) setStep('email');
    else void startEnrolment();
  };

  const sendLink = async () => {
    setBusy(true); setError('');
    try {
      await sendEmailCheck(user);
      setSentAt(Date.now()); setNow(Date.now());
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const continueAfterEmail = async () => {
    setBusy(true); setError('');
    try {
      if (await emailChecked(user)) { setBusy(false); await startEnrolment(); return; }
      setError("Your email isn't confirmed yet. Open the link in the email, then tap Continue.");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true); setError('');
    try {
      await unenrollTotp(user);
      onChange?.(false);
      setStep('off');
    } catch (e) {
      if (isRecentLoginError(e)) askWhoYouAre('turnOff');
      else fail(e);
    } finally {
      setBusy(false);
    }
  };

  // After confirming, carry on with what asked for it.
  const carryOn = async () => {
    if (after === 'enrol') { setBusy(false); await startEnrolment(); }
    else { setBusy(false); await turnOff(); }
  };

  const confirm = async (via: 'password' | 'apple' | 'google') => {
    setBusy(true); setError('');
    try {
      if (resolver) {
        await resolveTotpSignIn(resolver, code);
      } else if (via === 'apple') {
        await reauthenticateWithApple(user);
      } else if (via === 'google') {
        await reauthenticateWithGoogle(user);
      } else {
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? '', password));
      }
    } catch (e) {
      if (isMfaRequiredError(e)) {
        setResolver(mfaResolverFromError(e as never)); setCode(''); setBusy(false);
        return;
      }
      // A code from the authenticator app is checked whichever way came first.
      const through = resolver ? 'password' : via;
      if ((through === 'apple' && isAppleCancel(e)) || (through === 'google' && isGoogleCancel(e))) { setBusy(false); return; }
      setError(through === 'apple' ? appleErrorMessage(e) : through === 'google' ? googleErrorMessage(e) : mfaErrorMessage(e));
      setBusy(false);
      return;
    }
    await carryOn();
  };

  const finish = async () => {
    if (!enrolment) return;
    setBusy(true); setError('');
    try {
      await finishTotpEnrollment(user, enrolment.secret, code);
      onChange?.(true);
      setStep('done');
    } catch (e) {
      if (isRecentLoginError(e)) askWhoYouAre('enrol');
      else fail(e);
    } finally {
      setBusy(false);
    }
  };

  const copyKey = async () => {
    if (!enrolment) return;
    try {
      await navigator.clipboard.writeText(enrolment.secretKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("Couldn't copy. Select the key and copy it instead.");
    }
  };

  const errorBox = error && (
    <div className="mb-4 p-3 bg-rose-light/40 border border-rose/20 rounded-xl text-rose text-[13px] font-medium leading-relaxed" role="alert">{error}</div>
  );
  const para = 'text-[13px] text-muted-taupe leading-relaxed';
  const resendIn = Math.max(0, Math.ceil((sentAt + RESEND_AFTER_MS - now) / 1000));

  return (
    <Sheet title="Two-factor sign-in" icon="shield_lock" onClose={onClose} busy={busy}>
      {errorBox}

      {step === 'about' && (
        <>
          <p className={para}>
            Each time you sign in, Wall·ette asks for a 6-digit code from an authenticator app, such as Google
            Authenticator or Microsoft Authenticator, after your password or Google. Someone who has your password
            still can't get in.
          </p>
          <p className={`${para} mt-3`}>
            You'll need an authenticator app on your phone. It takes about a minute.
          </p>
          <button className={`${primaryButton} mt-5`} onClick={begin} disabled={busy}>
            {busy ? 'Getting ready…' : 'Set it up'}
          </button>
        </>
      )}

      {step === 'email' && (
        <>
          <p className="text-[15px] font-semibold text-premium-charcoal">Confirm your email first</p>
          <p className={`${para} mt-2`}>
            Two-factor sign-in needs a confirmed email.{' '}
            {sentAt
              ? <>We've sent a link to <span className="font-semibold text-premium-charcoal break-all">{user.email}</span>. Open it, then come back and tap Continue.</>
              : <>We'll send a link to <span className="font-semibold text-premium-charcoal break-all">{user.email}</span>. Open it, then come back here.</>}
          </p>
          {sentAt ? (
            <div className="flex flex-col gap-2.5 mt-5">
              <button className={primaryButton} onClick={continueAfterEmail} disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
              <button className={secondaryButton} onClick={sendLink} disabled={busy || resendIn > 0}>
                {resendIn > 0 ? `Send it again in ${resendIn}s` : 'Send it again'}
              </button>
              <p className="text-[12px] text-muted-taupe text-center">Not there? Check spam for an email from Wall-ette.</p>
            </div>
          ) : (
            <button className={`${primaryButton} mt-5`} onClick={sendLink} disabled={busy}>{busy ? 'Sending…' : 'Send the link'}</button>
          )}
        </>
      )}

      {step === 'confirm' && (
        <>
          <p className="text-[15px] font-semibold text-premium-charcoal">Confirm it's you</p>
          {resolver ? (
            <form onSubmit={e => { e.preventDefault(); void confirm(confirmVia); }}>
              <p className={`${para} mt-2 mb-4`}>Enter the 6-digit code from your authenticator app.</p>
              {codeField(code, setCode, 'tf-confirm-code')}
              <button type="submit" className={`${primaryButton} mt-4`} disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Continue'}</button>
            </form>
          ) : confirmVia === 'password' ? (
            <form onSubmit={e => { e.preventDefault(); void confirm('password'); }}>
              <p className={`${para} mt-2 mb-4`}>
                {after === 'enrol' ? 'Before you set up two-factor sign-in, enter your password.' : 'Before you turn it off, enter your password.'}
              </p>
              <Label htmlFor="tf-password">Password</Label>
              <input
                id="tf-password"
                type="password"
                autoComplete="current-password"
                enterKeyHint="done"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className={fieldClass}
                autoFocus
              />
              <button type="submit" className={`${primaryButton} mt-4`} disabled={busy || !password}>{busy ? 'Checking…' : 'Continue'}</button>
            </form>
          ) : (
            <>
              <p className={`${para} mt-2 mb-4`}>
                {after === 'enrol' ? 'Before you set up two-factor sign-in, confirm with ' : 'Before you turn it off, confirm with '}
                {confirmVia === 'apple' ? 'Apple.' : 'Google.'}
              </p>
              {confirmVia === 'apple'
                ? <AppleButton busy={busy} busyLabel="Checking…" onClick={() => void confirm('apple')} />
                : <GoogleButton label="Continue with Google" busy={busy} busyLabel="Checking…" onClick={() => void confirm('google')} />}
            </>
          )}
        </>
      )}

      {step === 'scan' && enrolment && (
        <>
          <p className="text-[15px] font-semibold text-premium-charcoal">1. Add Wall·ette to your authenticator app</p>
          <p className={`${para} mt-2`}>
            {onPhone()
              ? 'Tap Open in app, or copy the key and add it by hand. On another device, scan the code instead.'
              : 'Scan the code with your phone, or add the key by hand.'}
          </p>
          {qr && (
            <div className="flex justify-center mt-4">
              <img src={qr} alt="Code for your authenticator app" width={176} height={176} className="rounded-xl border border-premium-charcoal/[0.08]" />
            </div>
          )}
          <div className="bg-zen-bg rounded-2xl px-4 py-3 mt-4">
            <p className="text-[10px] uppercase tracking-widest text-muted-taupe font-bold mb-1">Key</p>
            <p className="text-[14px] font-mono text-premium-charcoal whitespace-pre-line select-all">{inFours(enrolment.secretKey)}</p>
          </div>
          <div className="flex gap-2.5 mt-3">
            {onPhone() && (
              <button className={secondaryButton} onClick={() => window.open(enrolment.uri, '_blank')}>
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">open_in_new</span>
                Open in app
              </button>
            )}
            <button className={secondaryButton} onClick={copyKey}>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{copied ? 'check' : 'content_copy'}</span>
              {copied ? 'Copied' : 'Copy key'}
            </button>
          </div>
          <form onSubmit={e => { e.preventDefault(); void finish(); }} className="mt-6">
            <p className="text-[15px] font-semibold text-premium-charcoal mb-3">2. Enter the code it shows</p>
            {codeField(code, setCode, 'tf-first-code')}
            <button type="submit" className={`${primaryButton} mt-4`} disabled={busy || code.length < 6}>{busy ? 'Turning on…' : 'Turn on'}</button>
          </form>
        </>
      )}

      {step === 'done' && (
        <>
          <p className="text-[15px] font-semibold text-premium-charcoal">Two-factor sign-in is on</p>
          <p className={`${para} mt-2`}>
            From your next sign-in, Wall·ette asks for a code from your authenticator app.
          </p>
          <p className={`${para} mt-3`}>
            Keep the key somewhere safe, in a password manager say, or add it to a second device now. If you lose
            your phone, the key brings your codes back.
          </p>
          <button className={`${primaryButton} mt-5`} onClick={onClose}>Done</button>
        </>
      )}

      {step === 'on' && (
        <>
          <p className={para}>
            Wall·ette asks for a code from your authenticator app each time you sign in.
          </p>
          <p className={`${para} mt-3`}>
            Lost your authenticator app and the key? Write to{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-sage underline-offset-2 hover:underline">{SUPPORT_EMAIL}</a>{' '}
            from this account's email, and we'll help once we're sure it's you.
          </p>
          <button
            className="w-full mt-5 bg-white border border-rose/30 text-rose py-3 rounded-2xl text-[15px] font-semibold active:scale-[0.98] transition-all disabled:opacity-50"
            onClick={turnOff}
            disabled={busy}
          >
            {busy ? 'Turning off…' : 'Turn off two-factor sign-in'}
          </button>
        </>
      )}

      {step === 'off' && (
        <>
          <p className="text-[15px] font-semibold text-premium-charcoal">Two-factor sign-in is off</p>
          <p className={`${para} mt-2`}>
            Signing in takes just your password or Google again. You can remove Wall·ette from your authenticator app.
          </p>
          <button className={`${primaryButton} mt-5`} onClick={onClose}>Done</button>
        </>
      )}
    </Sheet>
  );
};

export default TwoFactorSheet;
