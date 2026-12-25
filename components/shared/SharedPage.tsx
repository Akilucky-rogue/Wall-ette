import React, { useState, useSyncExternalStore } from 'react';
import HomeBar from '../home/HomeBar';
import { AppScreen } from '../../types';
import { Card, IconChip, SectionTitle } from '../ui/Paper';
import { Mascot } from '../ui/Brand';
import Garden from '../ui/Garden';
import { Avatar } from '../hub/common';
import { isLive, useShared } from '../../context/SharedContext';
import { useProfiles } from '../../context/ProfilesContext';
import type { Share } from '../../services/shareStore';
import PlanLock from '../account/PlanLock';
import { usePlan } from '../../services/plan';
import { atLeast, limitsOf } from '../../services/planRules';
import { useNotices } from '../../services/notices';
import { onPendingShare, pendingShare } from '../../services/shareInvites';
import { tick } from '../../utils/haptics';
import {
  ChangeShareSheet, LinkAgainSheet, OpenShareSheet, QuestionsSheet, shareLine, ShareWithSheet, StopShareSheet, untilText,
} from './SharedSheets';

type SheetState =
  | { kind: 'new' }
  | { kind: 'change' | 'link' | 'stop' | 'questions'; share: Share }
  | null;

const chip = 'px-3 py-1.5 rounded-full bg-white border border-sage-border text-[12px] font-semibold text-premium-charcoal active:scale-[0.98] transition-all';

/**
 * Home's Shared mode (docs: "Plan Shared, profiles and money terms" §3):
 * money people share with you (a client with their CA, a parent with a
 * child), to read, download and ask about; and what you share, with whom,
 * to change or stop. A sharing link opened on this device shows here.
 */
const SharedPage: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const { owned, seen, loaded, error, questions, setViewing } = useShared();
  const { profiles, active } = useProfiles();
  const pending = useSyncExternalStore(onPendingShare, pendingShare);
  const [sheet, setSheet] = useState<SheetState>(null);

  const view = (id: string) => { tick(); setViewing(id); onNavigate(AppScreen.SHARED_VIEW); };
  const profileName = (id?: string) => (id ? profiles.find(p => p.id === id)?.name ?? 'A profile' : null);
  // Three people on Free and Essential, ten with Plus (services/planRules.ts);
  // the server checks it too (functions/src/index.ts shareCreate).
  const { access } = usePlan();
  // A child's account (under 18) shows its entries to nobody here; the server refuses it too.
  const { child } = useNotices();
  const most = limitsOf(access).shares;
  const full = owned.length >= most;
  const more = full && !atLeast(access, 'plus');

  return (
    // Home's width, so the bar (and its switch) stays put between modes.
    <div className="relative w-full min-h-page max-w-[430px] md:max-w-3xl lg:max-w-6xl mx-auto pb-36 lg:pb-12">
      <Garden />
      <HomeBar mode="shared" onNavigate={onNavigate} />

      <div className="px-5 lg:px-8 pt-3 space-y-5 max-w-3xl mx-auto">
        {!loaded && (
          <Card className="flex items-center gap-3" aria-live="polite">
            <span className="material-symbols-outlined text-sage animate-spin" aria-hidden="true">progress_activity</span>
            <p className="text-[14px] text-muted-taupe">Getting what's shared…</p>
          </Card>
        )}

        {error && (
          <Card className="flex items-start gap-3" role="alert">
            <IconChip icon="cloud_off" tint="bg-rose-light text-rose" />
            <div>
              <p className="text-[14px] font-semibold text-premium-charcoal">Can't reach what's shared</p>
              <p className="text-[13px] text-muted-taupe">Check your connection. Your own wallet works as usual.</p>
            </div>
          </Card>
        )}

        {loaded && (
          <section aria-labelledby="shared-with-you">
            <SectionTitle as="h2"><span id="shared-with-you">Shared with you</span></SectionTitle>
            {seen.length === 0 ? (
              <Card className="text-center pt-6">
                <Mascot pose="welcome" height={110} className="mx-auto" />
                <h3 className="font-display font-bold text-[19px] text-premium-charcoal mt-3">Money shared with you shows here</h3>
                <p className="text-[14px] text-muted-taupe mt-1.5 max-w-[340px] mx-auto">
                  A client sharing with their CA, a parent with a child: open the link they sent on this device to see what they chose, read-only.
                </p>
              </Card>
            ) : (
              <ul className="space-y-3">
                {seen.map(s => {
                  const live = isLive(s);
                  const answered = (questions[s.id] ?? []).filter(q => q.answer).length;
                  return (
                    <li key={s.id}>
                      <button
                        onClick={() => live && view(s.id)}
                        disabled={!live}
                        className="w-full text-left bg-white rounded-3xl shadow-soft border border-black/[0.02] p-4 flex items-center gap-3 active:scale-[0.99] transition-all disabled:opacity-60"
                      >
                        <Avatar name={s.ownerName} size={42} />
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15px] font-semibold text-premium-charcoal truncate">{s.ownerName}'s money</span>
                          <span className="block text-[12px] text-muted-taupe">{shareLine(s)}</span>
                          <span className="block text-[12px] text-muted-taupe">
                            {live ? untilText(s.untilDay).replace('Until you stop it', `Until ${s.ownerName} stops it`) : 'Ended'}
                            {answered > 0 ? ` · ${answered} answered` : ''}
                          </span>
                        </span>
                        {live && <span className="material-symbols-outlined text-muted-taupe" aria-hidden="true">chevron_right</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {loaded && (
          <section aria-labelledby="you-share">
            <SectionTitle as="h2"><span id="you-share">You share</span></SectionTitle>
            <div className="space-y-3">
              {owned.map(s => {
                const asked = questions[s.id] ?? [];
                const waiting = asked.filter(q => !q.answer).length;
                const whose = profileName(s.profile);
                const elsewhere = (s.profile ?? null) !== (active ?? null);
                return (
                  <Card key={s.id} className="space-y-3">
                    <div className="flex items-start gap-3">
                      <Avatar name={s.viewerName ?? s.label} joined={!!s.viewerUid} size={42} />
                      <div className="flex-1 min-w-0">
                        <p className="text-[15px] font-semibold text-premium-charcoal truncate">
                          {s.label}{s.viewerName && s.viewerName !== s.label ? ` (${s.viewerName})` : ''}
                        </p>
                        <p className="text-[12px] text-muted-taupe">{shareLine(s)}</p>
                        <p className="text-[12px] text-muted-taupe">
                          {s.viewerUid ? untilText(s.untilDay) : 'Link not opened yet'}
                          {whose ? ` · ${whose}'s wallet` : ''}
                        </p>
                        {whose && elsewhere && <p className="text-[12px] text-sand-ink mt-0.5">Kept up to date while {whose}'s wallet is open.</p>}
                        {!whose && elsewhere && <p className="text-[12px] text-sand-ink mt-0.5">Kept up to date while your own wallet is open.</p>}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {s.viewerUid && (
                        <button onClick={() => { tick(); setSheet({ kind: 'questions', share: s }); }} className={`${chip} ${waiting ? 'border-sage bg-sage-light/50' : ''}`}>
                          {waiting ? `${waiting} to answer` : asked.length ? 'Questions' : 'No questions'}
                        </button>
                      )}
                      <button onClick={() => view(s.id)} className={chip}>See what they see</button>
                      <button onClick={() => { tick(); setSheet({ kind: 'change', share: s }); }} className={chip}>Change</button>
                      {!s.viewerUid && <button onClick={() => { tick(); setSheet({ kind: 'link', share: s }); }} className={chip}>Send the link</button>}
                    </div>
                  </Card>
                );
              })}
              <Card className="flex items-start gap-3">
                <IconChip icon="share_reviews" tint="bg-sage-light text-sage" />
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-premium-charcoal">
                    {child ? "A child's account can't show its entries" : owned.length ? 'Share with someone else' : 'Share with your CA, an adviser or family'}
                  </p>
                  <p className="text-[13px] text-muted-taupe mt-0.5">
                    {child
                      ? 'Your parent or guardian can see your money in your family, if you choose to show it there.'
                      : full
                      ? `You share with ${most} people, the most ${more ? 'on your plan' : 'there can be'}. Stop one to add someone else.`
                      : `They see what you choose: balances, a monthly summary or every entry, for the accounts and months you pick, until you stop it. Up to ${most} people.`}
                  </p>
                  {!child && (
                    <button
                      onClick={() => { tick(); setSheet({ kind: 'new' }); }}
                      disabled={full}
                      className="mt-3 px-3.5 py-2 rounded-full bg-sage text-white text-[13px] font-semibold shadow-soft disabled:opacity-50"
                    >
                      Share with someone
                    </button>
                  )}
                  {more && !child && <PlanLock reason="shares" compact className="mt-3" />}
                </div>
              </Card>
            </div>
          </section>
        )}
      </div>

      {pending && <OpenShareSheet code={pending} onOpened={view} onDone={() => setSheet(null)} />}
      {!pending && sheet?.kind === 'new' && <ShareWithSheet onClose={() => setSheet(null)} />}
      {!pending && sheet?.kind === 'change' && (
        <ChangeShareSheet share={sheet.share} onClose={() => setSheet(null)} onStop={() => setSheet({ kind: 'stop', share: sheet.share })} />
      )}
      {!pending && sheet?.kind === 'link' && <LinkAgainSheet share={sheet.share} onClose={() => setSheet(null)} />}
      {!pending && sheet?.kind === 'stop' && (
        <StopShareSheet share={sheet.share} mine onClose={() => setSheet(null)} onStopped={() => setSheet(null)} />
      )}
      {!pending && sheet?.kind === 'questions' && (
        <QuestionsSheet share={sheet.share} questions={questions[sheet.share.id] ?? []} onClose={() => setSheet(null)} />
      )}
    </div>
  );
};

export default SharedPage;
