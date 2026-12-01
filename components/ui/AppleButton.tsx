import React from 'react';

/** The only titles Apple's guidelines allow on the button. */
export type AppleButtonTitle = 'Continue with Apple' | 'Sign in with Apple' | 'Sign up with Apple';

interface AppleButtonProps {
  label?: AppleButtonTitle;
  busy?: boolean;
  busyLabel?: string;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}

const logo = (tone: 'white' | 'black'): string => `${import.meta.env.BASE_URL}brand/apple-logo-${tone}.svg`;

/** A logo file not in the build yet: the title alone, rather than a broken image. */
const hide = (e: React.SyntheticEvent<HTMLImageElement>) => { e.currentTarget.style.display = 'none'; };

/**
 * Sign in with Apple's button, made the way Apple's guidelines ask of an app's
 * own button: black in light themes and white in dark ones (styles.css
 * `.apple-btn`), Apple's own logo files (public/brand, from Apple's design
 * resources), the system font, and the same size as the Google button beside it.
 */
export function AppleButton({
  label = 'Continue with Apple', busy = false, busyLabel = 'Connecting…', disabled = false, onClick, className = '',
}: AppleButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className={`apple-btn w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl text-[15px] font-semibold active:scale-[0.98] transition-all disabled:opacity-60 disabled:cursor-not-allowed ${className}`}
    >
      <img src={logo('white')} alt="" aria-hidden="true" className="apple-logo-white h-5 w-auto shrink-0" onError={hide} />
      <img src={logo('black')} alt="" aria-hidden="true" className="apple-logo-black h-5 w-auto shrink-0" onError={hide} />
      <span>{busy ? busyLabel : label}</span>
    </button>
  );
}
