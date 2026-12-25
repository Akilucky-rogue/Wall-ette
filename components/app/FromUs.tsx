import React from 'react';
import { SUPPORT_EMAIL, SUPPORT_HOURS, SUPPORT_PHONE, SUPPORT_PHONE_URL } from '../../utils/site';

/** What Wall·ette writes to its members (services/notices.ts): its paragraphs, an empty line between them. */
export const Paragraphs: React.FC<{ text: string; className: string }> = ({ text, className }) => (
  <>
    {text.split(/\n\s*\n/).map((paragraph, i) => <p key={i} className={`whitespace-pre-line ${className}`}>{paragraph}</p>)}
  </>
);

const link = 'font-semibold text-sage underline underline-offset-2 break-words';

export const ReachUs: React.FC = () => (
  <p className="text-[13px] text-muted-taupe leading-relaxed">
    Questions? Write to <a href={`mailto:${SUPPORT_EMAIL}`} className={link}>{SUPPORT_EMAIL}</a> or
    call <a href={SUPPORT_PHONE_URL} className={`${link} whitespace-nowrap`}>{SUPPORT_PHONE}</a> ({SUPPORT_HOURS}).
  </p>
);
