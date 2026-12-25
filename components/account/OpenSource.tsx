import React, { useState } from 'react';
import { AppScreen } from '../../types';
import PageHeader from '../ui/PageHeader';
import Garden from '../ui/Garden';
import { IS_WEB, PLATFORM } from '../../utils/platform';
import { googleNotices, noticesFor, type LicenceGroup, type OpenSourceLists } from '../../services/openSource';
import { loadFile } from '../../services/screenFiles';
import lists from '../../assets/open-source/packages.json';
import licences from '../../assets/open-source/licences.json';

/**
 * Account → About → Open-source software (1.15.2): the projects in this app
 * by licence, each with its copyright notice, and the licence's whole text
 * (services/openSource.ts). On Android, also what Google lists inside its
 * own libraries, a file of its own that's read when it's asked for.
 */

// Account's frame (components/account/Profile.tsx): settings' width, centred.
const FRAME = 'relative flex min-h-page w-full flex-col max-w-[430px] md:max-w-2xl lg:max-w-3xl mx-auto overflow-x-hidden pb-32 lg:pb-12 bg-zen-bg';
const SECTION = IS_WEB ? 'px-6 pt-2 space-y-3 lg:px-8' : 'px-6 pt-2 space-y-3';
const LEGAL = 'whitespace-pre-wrap break-words font-sans text-[12px] leading-relaxed text-muted-taupe';

const Arrow: React.FC = () => (
  <span className="material-symbols-outlined text-[20px] text-muted-taupe/60 transition-transform" aria-hidden="true">expand_more</span>
);

/** A row that opens: its title, a line under it, and what it holds. */
const Opening: React.FC<{ title: string; line?: string; open?: boolean; className?: string; children: React.ReactNode }> = ({ title, line, open, className = '', children }) => (
  <details open={open} className={`[&[open]>summary>span:last-child]:rotate-180 ${className}`}>
    <summary className="flex items-center gap-3 px-4 py-3.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden active:bg-zen-cream transition-colors">
      <span className="flex-1 min-w-0">
        <span className="block text-[14px] font-semibold text-premium-charcoal">{title}</span>
        {line && <span className="block text-[12px] text-muted-taupe truncate">{line}</span>}
      </span>
      <Arrow />
    </summary>
    <div className="px-4 pb-4">{children}</div>
  </details>
);

export const Notices: React.FC<{ groups: LicenceGroup[]; open?: boolean }> = ({ groups, open }) => (
  <>
    {groups.map(g => (
      <Opening
        key={g.id}
        title={g.name}
        line={g.parts.map(p => p.name).join(', ')}
        open={open}
        className="bg-white rounded-3xl shadow-soft border border-black/[0.02] overflow-hidden"
      >
        <ul className="space-y-3">
          {g.parts.map(p => (
            <li key={`${p.name} ${p.copyright}`} className="text-[12px] text-muted-taupe leading-relaxed break-words">
              <a href={p.url} target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-sage underline decoration-sage/30 underline-offset-2">{p.name}</a>
              <span className="block">{p.copyright}</span>
              {p.note && <span className="block">{p.note}</span>}
            </li>
          ))}
        </ul>
        <pre className={`mt-4 pt-4 border-t border-premium-charcoal/[0.06] ${LEGAL}`}>{g.text}</pre>
        {g.id === 'google' && <GooglesOwn />}
      </Opening>
    ))}
  </>
);

/** What Google lists inside its Android libraries: a big file, so only when it's asked for. */
const GooglesOwn: React.FC = () => {
  const [state, setState] = useState<'closed' | 'loading' | 'failed' | ReturnType<typeof googleNotices>>('closed');
  const show = () => {
    setState('loading');
    loadFile(() => import('../../assets/open-source/google-android.txt?raw')).then(m => setState(googleNotices(m.default)), () => setState('failed'));
  };
  if (typeof state === 'string') {
    return (
      <button onClick={show} disabled={state === 'loading'} className="mt-3 px-4 py-2 rounded-full bg-sage-light text-sage text-[13px] font-semibold disabled:opacity-60">
        {state === 'loading' ? 'Opening…' : state === 'failed' ? 'It didn’t open. Try again' : 'Show them'}
      </button>
    );
  }
  return (
    <div className="mt-3 -mx-4 divide-y divide-premium-charcoal/[0.06] border-t border-premium-charcoal/[0.06]">
      <Opening title="Under the Apache License 2.0" line={state.apache.join(', ')}>
        <p className="text-[12px] text-muted-taupe leading-relaxed">{state.apache.join(', ')}. The licence’s text is on this page, under Apache License 2.0.</p>
      </Opening>
      {state.notices.map((n, i) => (
        <Opening key={i} title={n.name}>
          <pre className={LEGAL}>{n.text}</pre>
        </Opening>
      ))}
    </div>
  );
};

const OpenSource: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => (
  <div className={FRAME}>
    <Garden />
    <PageHeader title="Open-source software" onBack={() => onNavigate(AppScreen.SELF_ABOUT)} backLabel="Back to About" />
    <div className={SECTION}>
      <p className="px-1 pb-1 text-[13px] text-muted-taupe leading-relaxed">
        Wall·ette is built with software that other people share freely. These are the projects in this app, with their copyright notices and licences.
      </p>
      <Notices groups={noticesFor(PLATFORM, lists as OpenSourceLists, licences)} />
    </div>
  </div>
);

export default OpenSource;
