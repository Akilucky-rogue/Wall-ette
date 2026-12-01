import React, { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { reauthenticateWithCredential, EmailAuthProvider, type MultiFactorResolver } from 'firebase/auth';
import { auth, db } from '../services/firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { isBiometricAvailable, isBiometricEnabled, authenticateBiometric, preloadBiometric } from '../utils/biometric';
import { isMfaRequiredError, mfaResolverFromError, resolveTotpSignIn, mfaErrorMessage } from '../services/mfa';
import { signOutOfDevice } from '../services/session';
import { getUnsaved, subscribeUnsaved } from '../services/cloudSaves';
import { googleErrorMessage, googleSignInAvailable, hasPassword, isGoogleCancel, reauthenticateWithGoogle, signsInWithGoogle } from '../services/googleSignIn';
import { appleErrorMessage, appleSignInAvailable, isAppleCancel, reauthenticateWithApple, signsInWithApple } from '../services/appleSignIn';
import { sendResetLink } from '../services/passwordReset';
import { BrandIcon } from './ui/Brand';
import { GoogleButton } from './ui/GoogleButton';
import { AppleButton } from './ui/AppleButton';
import { SplashGarden } from './ui/Decor';

interface SecurityLockProps {
  onUnlock: () => void;
}

const SecurityLock: React.FC<SecurityLockProps> = ({ onUnlock }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const unsaved = useSyncExternalStore(subscribeUnsaved, getUnsaved);
  const [outWarned, setOutWarned] = useState(false);
  // How this account signs in: a password, Google, Apple, or more than one.
  // An account made with Google or Apple has no password to type here.
  const google = signsInWithGoogle(auth.currentUser);
  const apple = signsInWithApple(auth.currentUser);
  const withPassword = hasPassword(auth.currentUser) || (!google && !apple);
  const [busyWith, setBusyWith] = useState<'google' | 'apple' | null>(null);

  // Real TOTP second factor: set when reauth reports the account has 2FA
  const [totpResolver, setTotpResolver] = useState<MultiFactorResolver | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // Device biometric unlock (native only, user-enabled in Self → Security)
  const [bioReady, setBioReady] = useState(false);
  const bioAutoTried = useRef(false);

  const tryBiometric = async () => {
    setError('');
    const ok = await authenticateBiometric('Unlock your wallet');
    if (ok) {
      // Unlock the instant the OS confirms — the audit log is a network
      // write and must never sit between the fingerprint and the app.
      onUnlock();
      void logAttempt(true, 'BIOMETRIC');
    }
  };

  useEffect(() => {
    let cancelled = false;
    // Load the native plugin immediately so the auto-prompt isn't
    // waiting on a dynamic import.
    preloadBiometric();
    (async () => {
      const uid = auth.currentUser?.uid;
      if (!uid || !isBiometricEnabled(uid)) return;
      const available = await isBiometricAvailable();
      if (cancelled || !available) return;
      setBioReady(true);
      // Prompt automatically once on lock — the natural "glance to unlock" flow
      if (!bioAutoTried.current) {
        bioAutoTried.current = true;
        tryBiometric();
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  
  const logAttempt = async (success: boolean, method: 'PASSWORD' | 'MFA' | 'BIOMETRIC' | 'GOOGLE' | 'APPLE') => {
      if (!auth.currentUser) return;
      try {
          await addDoc(collection(db, `users/${auth.currentUser.uid}/security_logs`), {
              type: success ? 'UNLOCK_SUCCESS' : 'UNLOCK_FAILURE',
              method,
              timestamp: serverTimestamp(),
              userAgent: navigator.userAgent
          });
      } catch (err) {
          console.warn("Failed to log security event", err);
      }
  };

  const handlePasswordUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !auth.currentUser.email) return;

    setLoading(true);
    setError('');
    setInfo('');

    try {
        const credential = EmailAuthProvider.credential(auth.currentUser.email, password);
        await reauthenticateWithCredential(auth.currentUser, credential);

        onUnlock();
        void logAttempt(true, 'PASSWORD');
    } catch (err: any) {
        if (isMfaRequiredError(err)) {
            // Password was correct — account has 2FA, ask for the TOTP code
            setTotpResolver(mfaResolverFromError(err));
            setError('');
        } else {
            const code = err?.code;
            if (code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials') {
                // Only a wrong password counts as a failed unlock (and can
                // raise the bell's "failed unlock attempts" note).
                void logAttempt(false, 'PASSWORD');
                setError("Incorrect password.");
                setPassword('');
            } else if (code === 'auth/network-request-failed') {
                setError("You're offline. Connect to the internet and try again.");
            } else if (code === 'auth/too-many-requests') {
                setError('Too many attempts. Wait a few minutes, or reset your password.');
            } else {
                setError("Couldn't check your password. Try again.");
            }
        }
    } finally {
        setLoading(false);
    }
  };

  const handleProviderUnlock = async (via: 'google' | 'apple') => {
    if (!auth.currentUser) return;
    const method = via === 'apple' ? 'APPLE' : 'GOOGLE';
    setBusyWith(via);
    setError('');
    setInfo('');
    try {
        if (via === 'apple') await reauthenticateWithApple(auth.currentUser);
        else await reauthenticateWithGoogle(auth.currentUser);
        onUnlock();
        void logAttempt(true, method);
    } catch (err: any) {
        if (isMfaRequiredError(err)) {
            setTotpResolver(mfaResolverFromError(err));
        } else if (!(via === 'apple' ? isAppleCancel(err) : isGoogleCancel(err))) {
            // Another person's account is a failed unlock; being offline or
            // Google or Apple not answering is not.
            if (err?.code === 'auth/user-mismatch') void logAttempt(false, method);
            setError(via === 'apple' ? appleErrorMessage(err) : googleErrorMessage(err));
        }
    } finally {
        setBusyWith(null);
    }
  };

  const handleTotpVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!totpResolver) return;
    setLoading(true);
    setError('');
    try {
        await resolveTotpSignIn(totpResolver, totpCode);
        onUnlock();
        void logAttempt(true, 'MFA');
    } catch (err: any) {
        void logAttempt(false, 'MFA');
        setError(mfaErrorMessage(err));
        setTotpCode('');
    } finally {
        setLoading(false);
    }
  };

  const [resetBusy, setResetBusy] = useState(false);
  const handleForgotPassword = async () => {
      const address = auth.currentUser?.email;
      if (!address || resetBusy) return;
      setResetBusy(true);
      setError('');
      setInfo('');
      const result = await sendResetLink(address);
      setResetBusy(false);
      if (result.status === 'sent') {
          setInfo(`We've sent a link to set a new password to ${address}. It works for an hour.`);
      } else if (result.status === 'no-account') {
          // The signed-in account was deleted elsewhere.
          setError('This account no longer exists. Sign out to continue.');
      } else {
          setError(result.message);
      }
  };

  return (
    <div className="relative flex h-page w-full flex-col max-w-[430px] mx-auto bg-zen-bg overflow-hidden items-center justify-center px-8">
      {/* The splash's garden (components/ui/Decor.tsx) */}
      <SplashGarden />

      <div className="relative text-center mb-8">
        <div className="relative inline-flex items-center justify-center mb-6">
          <BrandIcon size={80} className="drop-shadow-md" />
          {/* Lock badge */}
          <div className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-full bg-white shadow-md flex items-center justify-center border-2 border-sage-light">
            <span className="material-symbols-outlined text-sage text-[16px]" aria-hidden="true">lock</span>
          </div>
        </div>
        <h1 className="text-premium-charcoal font-display text-2xl font-bold mb-2">Session locked</h1>
        <p className="text-muted-taupe text-[14px] leading-relaxed max-w-[280px] mx-auto">
          For your security, please verify your identity to continue.
        </p>
      </div>

      <div className="w-full bg-white rounded-[32px] p-8 shadow-soft border border-black/[0.02]">
        {totpResolver ? (
        <form onSubmit={handleTotpVerify}>
            {error && <div className="mb-4 text-center text-rose text-xs font-medium">{error}</div>}
            <p className="text-center text-[12px] text-muted-taupe mb-4">
                Enter the 6-digit code from your authenticator app
            </p>
            <div className="mb-6">
                <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="w-full text-center bg-zen-bg rounded-2xl px-5 py-4 text-premium-charcoal text-xl tracking-[0.5em] font-mono outline-none focus:ring-1 focus:ring-sage border border-transparent focus:border-sage/30 transition-all placeholder:tracking-normal placeholder:text-base placeholder:font-sans"
                    placeholder="000000"
                    maxLength={6}
                    autoFocus
                />
            </div>
            <button
                type="submit"
                disabled={loading || totpCode.length < 6}
                className="w-full bg-sage text-white py-4 rounded-2xl text-lg font-semibold shadow-soft hover:bg-sage/90 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed mb-3"
            >
                {loading ? 'Verifying...' : 'Verify code'}
            </button>
            <button
                type="button"
                onClick={() => { setTotpResolver(null); setTotpCode(''); setError(''); setPassword(''); }}
                className="w-full text-muted-taupe py-2 text-xs font-medium uppercase tracking-wider hover:text-premium-charcoal"
            >
                Back
            </button>
        </form>
        ) : (
        <form onSubmit={handlePasswordUnlock}>
            {error && <div className="mb-4 text-center text-rose text-xs font-medium">{error}</div>}
            {info && <div className="mb-4 text-center text-sage text-xs font-medium">{info}</div>}

            {withPassword && (
            <>
            <div className="mb-4">
                <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full text-center bg-zen-bg rounded-2xl px-5 py-4 text-premium-charcoal text-lg tracking-widest outline-none focus:ring-1 focus:ring-sage border border-transparent focus:border-sage/30 transition-all placeholder:tracking-normal placeholder:text-base"
                    placeholder="Enter password"
                    autoFocus
                />
            </div>

            <div className="flex justify-end mb-6">
                <button type="button" onClick={handleForgotPassword} disabled={resetBusy} className="text-[11px] text-muted-taupe hover:text-sage font-medium tracking-wide disabled:opacity-50">
                    {resetBusy ? 'Sending…' : 'Forgot password?'}
                </button>
            </div>

            <button
                type="submit"
                disabled={loading || busyWith !== null || password.length === 0}
                className="w-full bg-sage text-white py-4 rounded-2xl text-lg font-semibold shadow-soft hover:bg-sage/90 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
                {loading ? 'Verifying...' : 'Unlock wallet'}
            </button>
            </>
            )}

            {((google && googleSignInAvailable()) || (apple && appleSignInAvailable())) && (
                <>
                    {withPassword && (
                        <div className="relative flex items-center gap-2 py-4">
                            <div className="h-px bg-black/5 flex-1"></div>
                            <span className="text-[10px] text-muted-taupe uppercase tracking-widest">Or</span>
                            <div className="h-px bg-black/5 flex-1"></div>
                        </div>
                    )}
                    <div className="space-y-3">
                        {apple && appleSignInAvailable() && (
                            <AppleButton busyLabel="Checking with Apple…" busy={busyWith === 'apple'} disabled={loading || busyWith !== null} onClick={() => void handleProviderUnlock('apple')} />
                        )}
                        {google && googleSignInAvailable() && (
                            <GoogleButton
                                // Beside Apple's button, whose title Apple fixes, the same words.
                                label={apple && appleSignInAvailable() ? 'Continue with Google' : 'Unlock with Google'}
                                busyLabel="Checking with Google…" busy={busyWith === 'google'} disabled={loading || busyWith !== null}
                                onClick={() => void handleProviderUnlock('google')} />
                        )}
                    </div>
                </>
            )}

            {bioReady && (
                <>
                    <div className="relative flex items-center gap-2 py-4">
                        <div className="h-px bg-black/5 flex-1"></div>
                        <span className="text-[10px] text-muted-taupe uppercase tracking-widest">Or</span>
                        <div className="h-px bg-black/5 flex-1"></div>
                    </div>
                    <button
                        type="button"
                        onClick={tryBiometric}
                        className="w-full bg-white border border-sage-border text-premium-charcoal py-3 rounded-2xl text-base font-semibold shadow-sm hover:bg-sage-light/30 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                    >
                        <span className="material-symbols-outlined text-[20px] text-sage">fingerprint</span>
                        Unlock with biometrics
                    </button>
                </>
            )}
        </form>
        )}

        <div className="mt-6 text-center border-t border-premium-charcoal/[0.08] pt-4">
            {outWarned && unsaved.count > 0 && (
                <p role="alert" className="text-[12px] text-rose leading-snug mb-2 px-2">
                    {unsaved.count} change{unsaved.count === 1 ? '' : 's'} didn't save to your account. Signing out loses {unsaved.count === 1 ? 'it' : 'them'}.
                </p>
            )}
            <button
                onClick={() => {
                    // Changes the cloud refused are lost on sign-out: the first tap warns.
                    if (unsaved.count > 0 && !outWarned) { setOutWarned(true); return; }
                    setSigningOut(true); signOutOfDevice().catch(() => setSigningOut(false));
                }}
                disabled={signingOut}
                className="text-xs text-rose font-medium uppercase tracking-wider hover:text-rose/80 transition-colors disabled:opacity-60"
            >
                {signingOut ? 'Signing out…' : outWarned && unsaved.count > 0 ? 'Sign out anyway' : 'Sign out'}
            </button>
        </div>
      </div>
      
      <div className="absolute bottom-8 left-0 right-0 text-center">
        <p className="text-[10px] uppercase tracking-[0.3em] text-muted-taupe font-medium">
          Wall-ette Secured
        </p>
      </div>
    </div>
  );
};

export default SecurityLock;