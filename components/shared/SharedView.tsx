import React, { useEffect, useId, useMemo, useState } from 'react';
import { AppScreen } from '../../types';
import { Card, Segmented, SectionTitle } from '../ui/Paper';
import { dayLabel, fieldClass, Label, money, primaryButton, Sheet } from '../hub/common';
import { isLive, useQuestions, useShared } from '../../context/SharedContext';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/firebase';
import { copyMonths, entriesCsv, indiaDay, monthEntries, summaryCsv } from '../../services/sharedCopy';
import { booksCsv, fyName, sharedBookEntries, yearBooks } from '../../services/books';
import { presumptive, presumptiveRows } from '../../services/presumptive';
import { coverText, taxPack, taxPackCsv, taxYears, yearCover, yearText } from '../../services/taxPack';
import type { ShareWallet } from '../../services/shareTypes';
import { TaxPackLines } from '../vault/TaxPackView';
import { BooksBody } from '../vault/Books';
import {
  askQuestion, LIMITS, listenCopy, NATURE_NAMES, type CopyDoc, type Nature, type Share, type ShareBalances,
  type ShareEntry, type ShareMonth,
} from '../../services/shareStore';
import { exportFile } from '../../utils/exportFile';
import { tick } from '../../utils/haptics';
import { log } from '../../utils/log';
import PlanLock from '../account/PlanLock';
import { monthText, shareLine, StopShareSheet, untilText } from './SharedSheets';

type Tab = 'balances' | 'summary' | 'entries' | 'books' | 'tax';
const TAB_NAMES: Record<Tab, string> = { balances: 'Balances', summary: 'Summary', entries: 'Entries', books: 'Books', tax: 'Tax pack' };

const signed = (paise: number): string => `${paise < 0 ? '−' : ''}${money(paise)}`;

/** "Updated 2 Dec, 7:30 pm": when the owner's device last wrote any of it. */
function updatedText(docs: ReadonlyMap<string, CopyDoc>): string | null {
  let latest = '';
  for (const d of docs.values()) if (d.updatedAt > latest) latest = d.updatedAt;
  if (!latest) return null;
  const at = new Date(latest);
  return `Updated ${at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}

const Row: React.FC<{ label: React.ReactNode; value: string; sub?: string; strong?: boolean }> = ({ label, value, sub, strong }) => (
  <div className="flex items-center justify-between gap-3 py-2 border-b border-black/[0.04] last:border-0">
    <span className="min-w-0">
      <span className={`block text-[14px] truncate ${strong ? 'font-semibold text-premium-charcoal' : 'text-premium-charcoal'}`}>{label}</span>
      {sub && <span className="block text-[12px] text-muted-taupe">{sub}</span>}
    </span>
    <span className={`text-[14px] shrink-0 tabular-nums ${strong ? 'font-semibold text-premium-charcoal' : 'text-premium-charcoal'}`}>{value}</span>
  </div>
);

/**
 * One share, read-only (docs: "Plan Shared, profiles and money terms" §3):
 * what its owner chose to show, as their device last wrote it: balances, a
 * summary of each month, every entry. To read, download as CSV, and ask
 * about an entry. The owner opens it too, to see what the person sees.
 */
const SharedView: React.FC<{ onNavigate: (screen: AppScreen) => void }> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { seen, owned, viewing, setViewing } = useShared();
  const share = useMemo(() => seen.find(s => s.id === viewing) ?? owned.find(s => s.id === viewing) ?? null, [seen, owned, viewing]);
  const mine = !!share && share.ownerUid === user?.uid;
  const [docs, setDocs] = useState<Map<string, CopyDoc> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const shareId = share?.id ?? null;
  const live = !!share && (mine || isLive(share));

  useEffect(() => {
    setDocs(null);
    setError(null);
    if (!shareId || !live) return;
    return listenCopy(db, shareId, setDocs, e => {
      log.warn('Shared copy:', (e as { code?: string }).code || e.message);
      setError((e as { code?: string }).code === 'permission-denied' ? 'This share has ended.' : "Can't reach it just now. Check your connection.");
    });
  }, [shareId, live]);

  const back = () => { setViewing(null); onNavigate(AppScreen.SHARED); };

  if (!share) {
    return (
      <div className="w-full min-h-page max-w-[430px] md:max-w-3xl mx-auto px-5 pt-8 pb-36">
        <Card className="text-center space-y-3">
          <p className="text-[15px] text-premium-charcoal">That share isn't open here any more.</p>
          <button onClick={back} className={primaryButton}>Back to Shared</button>
        </Card>
      </div>
    );
  }

  // Every entry adds the tax pack for a CA (services/taxPack.ts), and a business's or an HUF's Books (ShareBody).
  const levels: Tab[] = share.level === 'balances' ? ['balances'] : share.level === 'summary' ? ['balances', 'summary'] : ['balances', 'summary', 'entries', 'tax'];
  return (
    <div className="relative w-full min-h-page max-w-[430px] md:max-w-3xl lg:max-w-5xl mx-auto pb-36 lg:pb-12">
      <div className="bg-zen-bg/80 backdrop-blur-md px-5 lg:px-8 pt-5 md:pt-6 pb-3 page-head sticky top-0 z-30">
        <div className="flex items-center gap-2 max-w-3xl">
          <button onClick={back} aria-label="Back to Shared" className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center hover:bg-black/[0.04]">
            <span className="material-symbols-outlined text-premium-charcoal" aria-hidden="true">arrow_back</span>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="font-display font-bold text-[18px] min-[400px]:text-[20px] text-premium-charcoal truncate">
              {mine ? `What ${share.viewerName ?? share.label} sees` : `${share.ownerName}'s money`}
            </h1>
            <p className="text-[12px] text-muted-taupe">{shareLine(share)}</p>
          </div>
          {!mine && (
            <button onClick={() => { tick(); setStopping(true); }} className="text-[12px] font-semibold text-muted-taupe hover:text-rose px-2 py-1">
              Stop seeing
            </button>
          )}
        </div>
      </div>

      <div className="px-5 lg:px-8 pt-2 space-y-4 max-w-3xl">
        <p className="text-[12px] text-muted-taupe flex items-center gap-1.5">
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">visibility</span>
          View only · {live ? untilText(share.untilDay).replace('Until you stop it', mine ? 'Until you stop it' : `Until ${share.ownerName} stops it`) : 'Ended'}
          {docs && updatedText(docs) ? ` · ${updatedText(docs)}` : ''}
        </p>
        {error && <Card role="alert"><p className="text-[14px] text-premium-charcoal">{error}</p></Card>}
        {!error && !docs && live && (
          <Card className="flex items-center gap-3" aria-live="polite">
            <span className="material-symbols-outlined text-sage animate-spin" aria-hidden="true">progress_activity</span>
            <p className="text-[14px] text-muted-taupe">Getting it…</p>
          </Card>
        )}
        {docs && docs.size === 0 && (
          <Card>
            <p className="text-[14px] text-premium-charcoal">Nothing here yet.</p>
            <p className="text-[13px] text-muted-taupe mt-1">
              {mine ? 'This device writes it in a moment, while your wallet is open.' : `It comes from ${share.ownerName}'s device the next time they open Wall·ette.`}
            </p>
          </Card>
        )}
        {docs && docs.size > 0 && <ShareBody share={share} docs={docs} tabs={levels} mine={mine} />}
      </div>

      {stopping && (
        <StopShareSheet share={share} mine={false} onClose={() => setStopping(false)} onStopped={() => { setStopping(false); back(); }} />
      )}
    </div>
  );
};

const ShareBody: React.FC<{ share: Share; docs: ReadonlyMap<string, CopyDoc>; tabs: Tab[]; mine: boolean }> = ({ share, docs, tabs: levelTabs, mine }) => {
  // A business's or an HUF's wallet says so on its balances: at Every entry, its Books too.
  const balances = docs.get('balances') as ShareBalances | undefined;
  const wallet = balances?.wallet;
  // The tax pack is the owner's Plus's: without it the person sees no Tax pack
  // tab, and the owner, looking at what they see, sees what opens it.
  const noTax = balances?.taxPack === false && !mine;
  const tabs = useMemo<Tab[]>(() => {
    const t = noTax ? levelTabs.filter(x => x !== 'tax') : levelTabs;
    // At Every entry, a business's or an HUF's Books come before the tax pack.
    if (!wallet || !levelTabs.includes('tax')) return t;
    return [...t.filter(x => x !== 'tax'), 'books', ...(t.includes('tax') ? ['tax' as const] : [])];
  }, [wallet, levelTabs, noTax]);
  const [picked, setTab] = useState<Tab>(levelTabs.includes('entries') ? 'entries' : levelTabs[levelTabs.length - 1]);
  const tab = tabs.includes(picked) ? picked : tabs.includes('entries') ? 'entries' : tabs[tabs.length - 1];
  const months = useMemo(() => copyMonths(docs).reverse(), [docs]);
  // The newest month with anything in it, to start.
  const [month, setMonth] = useState<string | null>(null);
  const shown = month && months.includes(month) ? month
    : months.find(m => { const d = docs.get(`m_${m}`) as ShareMonth | undefined; return !!d && (d.inflow > 0 || d.outflow > 0); }) ?? months[0] ?? null;
  const [note, setNote] = useState<string | null>(null);

  const download = async (what: 'summary' | 'entries' | 'month') => {
    const { csv, rows } = what === 'summary' ? summaryCsv(docs) : entriesCsv(docs, what === 'month' ? shown ?? undefined : undefined);
    const who = share.ownerName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'shared';
    const name = `wall-ette-${who}-${what === 'summary' ? 'summary' : what === 'month' ? `entries-${shown}` : 'entries'}.csv`;
    try {
      const how = await exportFile(name, 'text/csv;charset=utf-8;', csv);
      setNote(`${rows} ${what === 'summary' ? 'months' : 'entries'} ${how === 'downloaded' ? 'downloaded' : 'ready to save or send'}.`);
    } catch {
      setNote("Couldn't save the file. Try again.");
    }
  };

  return (
    <div className="space-y-4">
      {tabs.length > 1 && (
        <Segmented
          label="What to show"
          value={tab}
          onChange={v => { tick(); setTab(v); }}
          options={tabs.map(t => ({ value: t, label: TAB_NAMES[t] }))}
        />
      )}
      {tab === 'balances' && <BalancesTab b={docs.get('balances') as ShareBalances | undefined} share={share} />}
      {(tab === 'summary' || tab === 'entries') && months.length === 0 && (
        <Card><p className="text-[14px] text-muted-taupe">No months here yet{mine ? '' : `: they come from ${share.ownerName}'s device`}.</p></Card>
      )}
      {(tab === 'summary' || tab === 'entries') && months.length > 0 && shown && (
        <MonthPicker months={months} value={shown} onChange={setMonth} />
      )}
      {tab === 'summary' && shown && <SummaryTab m={docs.get(`m_${shown}`) as ShareMonth} months={months.map(x => docs.get(`m_${x}`) as ShareMonth)} onPick={setMonth} />}
      {tab === 'entries' && shown && <EntriesTab share={share} month={shown} entries={monthEntries(docs, shown)} mine={mine} />}
      {tab === 'books' && wallet && <BooksTab share={share} docs={docs} wallet={wallet} />}
      {tab === 'tax' && (balances?.taxPack === false ? <PlanLock reason="tax-pack" /> : <TaxTab share={share} docs={docs} business={wallet?.type === 'business'} />)}
      {(tab === 'summary' || tab === 'entries') && (
        <Card className="space-y-2">
          <SectionTitle>Download</SectionTitle>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => download('summary')} className="px-3.5 py-2 rounded-full bg-white border border-sage-border text-[13px] font-semibold text-premium-charcoal">Summary (CSV)</button>
            {tabs.includes('entries') && shown && <button onClick={() => download('month')} className="px-3.5 py-2 rounded-full bg-white border border-sage-border text-[13px] font-semibold text-premium-charcoal">{monthText(shown)} entries (CSV)</button>}
            {tabs.includes('entries') && <button onClick={() => download('entries')} className="px-3.5 py-2 rounded-full bg-white border border-sage-border text-[13px] font-semibold text-premium-charcoal">Every entry (CSV)</button>}
          </div>
          {note && <p role="status" className="text-[12px] text-muted-taupe">{note}</p>}
        </Card>
      )}
    </div>
  );
};

const MonthPicker: React.FC<{ months: string[]; value: string; onChange: (m: string) => void }> = ({ months, value, onChange }) => {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-[12px] font-semibold text-muted-taupe">Month</label>
      <select id={id} value={value} onChange={e => { tick(); onChange(e.target.value); }} className="bg-white border border-black/[0.08] rounded-full px-3 py-1.5 text-[14px] font-semibold text-premium-charcoal shadow-soft">
        {months.map(m => <option key={m} value={m}>{monthText(m)}</option>)}
      </select>
    </div>
  );
};

const BalancesTab: React.FC<{ b?: ShareBalances; share: Share }> = ({ b, share }) => {
  if (!b) return <Card><p className="text-[14px] text-muted-taupe">The balances aren't here yet.</p></Card>;
  const icon = (k: 'bank' | 'cash' | 'other') => (k === 'cash' ? 'payments' : k === 'other' ? 'receipt_long' : 'account_balance');
  return (
    <div className="space-y-4">
      <Card>
        <p className="text-[12px] text-muted-taupe">{share.allAccounts ? 'All accounts' : share.accountNames.join(', ')}, as of {dayLabel(b.asOf).toLowerCase()}</p>
        <p className="font-display font-bold text-[30px] text-premium-charcoal tabular-nums mt-1">{signed(b.total)}</p>
        <div className="mt-3">
          {b.accounts.map((a, i) => (
            <Row key={i} label={<span className="flex items-center gap-2"><span className="material-symbols-outlined text-[18px] text-muted-taupe" aria-hidden="true">{icon(a.k)}</span>{a.n}</span>} value={signed(a.b)} />
          ))}
        </div>
      </Card>
      <Card>
        <SectionTitle>Over the months shared</SectionTitle>
        <Row label="Put into investments" value={money(b.investing.out)} />
        <Row label="Taken out of investments" value={money(b.investing.in)} />
        <Row label="Borrowed" value={money(b.borrowing.in)} sub="Loans and card credits received" />
        <Row label="Repaid" value={money(b.borrowing.out)} sub="EMIs and card bills paid" />
      </Card>
    </div>
  );
};

const byKind = (m: Partial<Record<Nature, number>>): [Nature, number][] =>
  (Object.entries(m) as [Nature, number][]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);

const SummaryTab: React.FC<{ m?: ShareMonth; months: ShareMonth[]; onPick: (m: string) => void }> = ({ m, months, onPick }) => {
  if (!m) return null;
  const cats = Object.entries(m.byCategory).sort((a, b) => b[1] - a[1]);
  const top = cats[0]?.[1] ?? 0;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Card><p className="text-[12px] text-muted-taupe">Inflow</p><p className="font-display font-bold text-[20px] text-sage tabular-nums">{money(m.inflow)}</p></Card>
        <Card><p className="text-[12px] text-muted-taupe">Outflow</p><p className="font-display font-bold text-[20px] text-premium-charcoal tabular-nums">{money(m.outflow)}</p></Card>
        <Card><p className="text-[12px] text-muted-taupe">Income</p><p className="font-display font-bold text-[18px] text-premium-charcoal tabular-nums">{money(m.income)}</p></Card>
        <Card><p className="text-[12px] text-muted-taupe">Spending</p><p className="font-display font-bold text-[18px] text-premium-charcoal tabular-nums">{money(m.spending)}</p></Card>
      </div>
      <p className="text-[12px] text-muted-taupe -mt-1">Inflow and outflow leave out money moved between the accounts shared.</p>
      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <SectionTitle>In, by kind</SectionTitle>
          {byKind(m.inBy).length ? byKind(m.inBy).map(([k, v]) => <Row key={k} label={NATURE_NAMES[k]} value={money(v)} />) : <p className="text-[13px] text-muted-taupe">Nothing came in.</p>}
        </Card>
        <Card>
          <SectionTitle>Out, by kind</SectionTitle>
          {byKind(m.outBy).length ? byKind(m.outBy).map(([k, v]) => <Row key={k} label={NATURE_NAMES[k]} value={money(v)} />) : <p className="text-[13px] text-muted-taupe">Nothing went out.</p>}
        </Card>
      </div>
      <Card>
        <SectionTitle>Spending by category</SectionTitle>
        {cats.length === 0 && <p className="text-[13px] text-muted-taupe">No spending this month.</p>}
        <ul className="space-y-2.5">
          {cats.map(([c, v]) => (
            <li key={c}>
              <div className="flex justify-between gap-3 text-[14px]"><span className="text-premium-charcoal truncate">{c}</span><span className="tabular-nums text-premium-charcoal shrink-0">{money(v)}</span></div>
              <div className="h-1.5 rounded-full bg-black/[0.05] mt-1" aria-hidden="true"><div className="h-full rounded-full bg-sage/70" style={{ width: `${top ? Math.max(2, (v / top) * 100) : 0}%` }} /></div>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <SectionTitle>Each month</SectionTitle>
        <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 text-[12px] text-muted-taupe font-semibold pb-1 border-b border-black/[0.06]">
          <span>Month</span><span className="text-right">Inflow</span><span className="text-right">Outflow</span>
        </div>
        <ul>
          {months.map(x => (
            <li key={x.month}>
              <button onClick={() => { tick(); onPick(x.month); }} aria-current={x.month === m.month} className={`w-full grid grid-cols-[1fr_auto_auto] gap-x-4 py-2 text-[14px] text-left border-b border-black/[0.04] last:border-0 ${x.month === m.month ? 'font-semibold text-sage' : 'text-premium-charcoal'}`}>
                <span>{monthText(x.month)}</span><span className="text-right tabular-nums">{money(x.inflow)}</span><span className="text-right tabular-nums">{money(x.outflow)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
};

const EntriesTab: React.FC<{ share: Share; month: string; entries: ShareEntry[]; mine: boolean }> = ({ share, month, entries, mine }) => {
  const id = useId();
  const [find, setFind] = useState('');
  const [asking, setAsking] = useState<ShareEntry | null>(null);
  const questions = useQuestions(share.id);
  const asked = useMemo(() => new Map(questions.map(q => [q.entryId, q])), [questions]);
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    return q ? entries.filter(e => `${e.p} ${e.c} ${e.ac ?? ''} ${e.no ?? ''}`.toLowerCase().includes(q)) : entries;
  }, [entries, find]);
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={id} className="sr-only">Find an entry</label>
        <input id={id} value={find} onChange={e => setFind(e.target.value)} placeholder={`Find in ${monthText(month)}`} className={`${fieldClass} bg-white`} />
      </div>
      <Card flush>
        {shown.length === 0 && <p className="text-[14px] text-muted-taupe p-5">{entries.length ? 'Nothing matches.' : 'No entries this month.'}</p>}
        <ul>
          {shown.map(e => {
            const q = asked.get(e.id);
            return (
              <li key={e.id} className="border-b border-black/[0.04] last:border-0">
                <button onClick={() => { if (!mine) { tick(); setAsking(e); } }} disabled={mine} className="w-full text-left px-5 py-3 flex items-start gap-3 disabled:cursor-default hover:bg-black/[0.015]">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold text-premium-charcoal truncate">{e.p}</span>
                    <span className="block text-[12px] text-muted-taupe truncate">
                      {dayLabel(e.d)} · {e.c} · {NATURE_NAMES[e.n] ?? 'Other'}{e.ac ? ` · ${e.ac}` : ''}
                    </span>
                    {e.no && <span className="block text-[12px] text-muted-taupe italic truncate">{e.no}</span>}
                    {q && <span className="block text-[12px] text-sage font-semibold mt-0.5">{q.answer ? 'Answered' : 'Asked'}</span>}
                  </span>
                  <span className={`text-[14px] font-semibold tabular-nums shrink-0 ${e.t === 'i' ? 'text-sage' : 'text-premium-charcoal'}`}>{e.t === 'i' ? '+' : '−'}{money(e.a)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
      {!mine && <p className="text-[12px] text-muted-taupe">Tap an entry to ask {share.ownerName} about it.</p>}
      {asking && <AskSheet share={share} month={month} entry={asking} onClose={() => setAsking(null)} />}
    </div>
  );
};

const AskSheet: React.FC<{ share: Share; month: string; entry: ShareEntry; onClose: () => void }> = ({ share, month, entry, onClose }) => {
  const id = useId();
  const all = useQuestions(share.id).filter(q => q.entryId === entry.id);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      await askQuestion(db, share.id, { entryId: entry.id, month, entry: { d: entry.d, p: entry.p, a: entry.a }, text, askedAt: new Date().toISOString() });
      tick();
      setText('');
    } catch (e) {
      setError((e as { code?: string }).code === 'permission-denied' ? 'This share has ended.' : "That didn't send. Try again.");
    }
    setBusy(false);
  };
  return (
    <Sheet title={`Ask ${share.ownerName}`} icon="forum" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        <div className="rounded-2xl bg-zen-bg border border-black/[0.06] px-4 py-3">
          <div className="flex justify-between gap-3"><p className="text-[14px] font-semibold text-premium-charcoal truncate">{entry.p}</p><p className="text-[14px] font-semibold tabular-nums">{entry.t === 'i' ? '+' : '−'}{money(entry.a)}</p></div>
          <p className="text-[12px] text-muted-taupe">{dayLabel(entry.d)} · {entry.c} · {NATURE_NAMES[entry.n] ?? 'Other'}</p>
        </div>
        {all.map(q => (
          <div key={q.id} className="space-y-1">
            <p className="text-[14px] text-premium-charcoal">"{q.text}"</p>
            <p className="text-[13px] text-muted-taupe">{q.answer ? `${share.ownerName}: ${q.answer}` : 'Waiting for an answer.'}</p>
          </div>
        ))}
        <div>
          <Label htmlFor={`${id}-q`}>Your question</Label>
          <textarea id={`${id}-q`} value={text} onChange={e => setText(e.target.value)} maxLength={LIMITS.question} rows={3} placeholder="What was this for?" className={fieldClass} />
        </div>
        {error && <p role="alert" className="text-[13px] text-rose">{error}</p>}
        <button onClick={ask} disabled={busy || !text.trim()} className={primaryButton}>{busy ? 'Sending…' : 'Ask'}</button>
        <p className="text-[12px] text-muted-taupe">{share.ownerName} sees it with the entry and answers in Wall·ette.</p>
      </div>
    </Sheet>
  );
};

// ── The tax pack (Every entry) ───────────────────────────────────────────────

const TaxTab: React.FC<{ share: Share; docs: ReadonlyMap<string, CopyDoc>; business: boolean }> = ({ share, docs, business }) => {
  const id = useId();
  const months = useMemo(() => copyMonths(docs), [docs]);
  const years = useMemo(() => taxYears(months), [months]);
  const [fy, setFy] = useState<string | null>(null);
  const shownFy = fy && years.includes(fy) ? fy : years[0] ?? null;
  // From 1.15.0 the owner's device writes the year's pack from their ledger (gross income,
  // TDS, the lender's split of EMIs); before, it's found from the entries shared.
  const fromLedger = useMemo(() => {
    const d = shownFy ? docs.get(`tx_${shownFy.slice(0, 4)}`) : undefined;
    return d && d.kind === 'tax' ? d.pack : null;
  }, [docs, shownFy]);
  const pack = useMemo(
    () => fromLedger ?? (shownFy ? taxPack(months.flatMap(m => monthEntries(docs, m)), shownFy, months) : null),
    [fromLedger, docs, months, shownFy],
  );
  const [note, setNote] = useState<string | null>(null);
  if (!pack) return <Card><p className="text-[14px] text-muted-taupe">No months here yet, so no tax pack.</p></Card>;

  const download = async () => {
    const { csv, rows } = taxPackCsv(pack);
    const who = share.ownerName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'shared';
    try {
      const how = await exportFile(`wall-ette-${who}-tax-pack-${pack.fy.slice(0, 4)}.csv`, 'text/csv;charset=utf-8;', csv);
      setNote(`${rows} rows ${how === 'downloaded' ? 'downloaded' : 'ready to save or send'}.`);
    } catch {
      setNote("Couldn't save the file. Try again.");
    }
  };

  return (
    <div className="space-y-4">
      {years.length > 1 && (
        <div className="flex items-center gap-2">
          <label htmlFor={id} className="text-[12px] font-semibold text-muted-taupe">Year</label>
          <select id={id} value={shownFy ?? ''} onChange={e => { tick(); setFy(e.target.value); }} className="bg-white border border-black/[0.08] rounded-full px-3 py-1.5 text-[14px] font-semibold text-premium-charcoal shadow-soft">
            {years.map(y => <option key={y} value={y}>{yearText(y)}</option>)}
          </select>
        </div>
      )}
      <Card className="space-y-2">
        <h2 className="font-display font-bold text-[17px] text-premium-charcoal">{pack.year}</h2>
        <p className="text-[13px] text-premium-charcoal">
          Possible items for a CA to check. {coverText(pack, indiaDay())}{share.allAccounts ? '' : ` From ${share.accountNames.join(', ')} only.`}
        </p>
        <p className="text-[12px] text-muted-taupe">
          {fromLedger
            ? `From ${share.ownerName}'s books: income before tax deducted, TDS by kind, and home loan interest as the lender split it. Check each one. Not tax advice:`
            : `Found from ${share.ownerName}'s categories and payees, so check each one. Not tax advice:`} {pack.act === '1961' ? 'Form 16' : 'Form 130'}, the AIS and your judgement decide.
          {pack.act === '2025' ? ' Section numbers are the Income-tax Act, 2025\'s, with the 1961 Act\'s in brackets.' : ''}
        </p>
        {business && <p className="text-[12px] text-muted-taupe">The business's presumptive income is in Books.</p>}
      </Card>
      <TaxPackLines key={pack.fy} pack={pack} />
      <Card className="space-y-2">
        <SectionTitle>Download</SectionTitle>
        <button onClick={download} className="px-3.5 py-2 rounded-full bg-white border border-sage-border text-[13px] font-semibold text-premium-charcoal">Tax pack (CSV)</button>
        {note && <p role="status" className="text-[12px] text-muted-taupe">{note}</p>}
      </Card>
    </div>
  );
};

// ── A business's or an HUF's Books (Every entry) ─────────────────────────────

const BooksTab: React.FC<{ share: Share; docs: ReadonlyMap<string, CopyDoc>; wallet: ShareWallet }> = ({ share, docs, wallet }) => {
  const id = useId();
  const business = wallet.type === 'business';
  const months = useMemo(() => copyMonths(docs), [docs]);
  const entries = useMemo(() => sharedBookEntries(months.flatMap(m => monthEntries(docs, m))), [docs, months]);
  const years = useMemo(() => taxYears(months), [months]);
  const [fy, setFy] = useState<string | null>(null);
  const shownFy = fy && years.includes(fy) ? fy : years[0] ?? null;
  const today = indiaDay();
  const b = useMemo(() => (shownFy ? yearBooks(entries, shownFy, today) : null), [entries, shownFy, today]);
  const does = wallet.does ?? 'other';
  const form = wallet.form ?? 'proprietorship';
  const gst = !!wallet.gst;
  const pre = useMemo(() => (b && business ? presumptive(b, { does, form, gst }) : null), [b, business, does, form, gst]);
  const [note, setNote] = useState<string | null>(null);
  if (!b || !shownFy) return <Card><p className="text-[14px] text-muted-taupe">No months here yet, so no books.</p></Card>;
  const name = (y: string) => (business ? fyName(y) : yearText(y));

  const download = async () => {
    const { csv, rows } = booksCsv(b, entries, business ? 'business' : 'huf', pre ? presumptiveRows(pre) : []);
    const who = share.ownerName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'shared';
    try {
      const how = await exportFile(`wall-ette-${who}-books-${shownFy.slice(0, 4)}.csv`, 'text/csv;charset=utf-8;', csv);
      setNote(`${rows} rows ${how === 'downloaded' ? 'downloaded' : 'ready to save or send'}.`);
    } catch {
      setNote("Couldn't save the file. Try again.");
    }
  };

  return (
    <div className="space-y-4">
      {years.length > 1 && (
        <div className="flex items-center gap-2">
          <label htmlFor={id} className="text-[12px] font-semibold text-muted-taupe">Year</label>
          <select id={id} value={shownFy} onChange={e => { tick(); setFy(e.target.value); setNote(null); }} className="bg-white border border-black/[0.08] rounded-full px-3 py-1.5 text-[14px] font-semibold text-premium-charcoal shadow-soft">
            {years.map(y => <option key={y} value={y}>{name(y)}</option>)}
          </select>
        </div>
      )}
      <Card className="space-y-2">
        <h2 className="font-display font-bold text-[17px] text-premium-charcoal">{name(shownFy)}</h2>
        <p className="text-[13px] text-premium-charcoal">
          {share.ownerName}'s {business ? 'books' : 'income and outgoings'} from the entries shared. {coverText(yearCover(shownFy, months), today)}{share.allAccounts ? '' : ` From ${share.accountNames.join(', ')} only.`}
        </p>
        <p className="text-[12px] text-muted-taupe">
          On a cash basis, from {share.ownerName}'s categories: money in and out in the year. Not accounting or tax advice.
        </p>
      </Card>
      <BooksBody b={b} business={business} pre={pre} />
      <Card className="space-y-2">
        <SectionTitle>Download</SectionTitle>
        <button onClick={download} className="px-3.5 py-2 rounded-full bg-white border border-sage-border text-[13px] font-semibold text-premium-charcoal">Books (CSV)</button>
        {note && <p role="status" className="text-[12px] text-muted-taupe">{note}</p>}
      </Card>
    </div>
  );
};

export default SharedView;
