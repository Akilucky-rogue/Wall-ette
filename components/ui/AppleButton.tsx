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
 * `.apple-btn`), with Apple's own logo files (public/brand: "Left-aligned,
 * Medium" from Apple's design resources, unaltered). The logo file is as tall
 * as the button, with no padding added (it has its own), and the title is 43%
 * of the button's height, as with Apple's system button: 44px tall (Apple's
 * usual height), so 19px. On a narrow phone the title shrinks a little, to
 * keep the 8% margin Apple asks for at its end (styles.css `.apple-btn-title`).
 * The same height as the Google button beside it.
 */
export function AppleButton({
  label = 'Continue with Apple', busy = false, busyLabel = 'Connecting…', disabled = false, onClick, className = '',
}: AppleButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className={`apple-btn w-full h-11 flex items-center justify-center rounded-2xl leading-none font-medium active:scale-[0.98] transition-transform disabled:opacity-60 disabled:cursor-not-allowed ${className}`}
    >
      <img src={logo('white')} alt="" aria-hidden="true" className="apple-logo-white h-full w-auto shrink-0" onError={hide} />
      <img src={logo('black')} alt="" aria-hidden="true" className="apple-logo-black h-full w-auto shrink-0" onError={hide} />
      <span className="apple-btn-title">{busy ? busyLabel : label}</span>
    </button>
  );
}
