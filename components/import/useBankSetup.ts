/**
 * Your own bank (from 1.10.0, services/bankProfile.ts; in a hook of its own
 * from 1.13.0): a statement the built-in readers can't read is read with the
 * set-up saved for its heading row, or set up once (BankSetup, the SETUP
 * stage) and then read with it. `ownBank` is the statement read that way,
 * for the review's Change set-up and its line on how the set-up was kept.
 * The import itself (useImport.ts) keeps the stages, the review and the
 * import, and lends this hook what it needs to move them (SetupHost).
 */
import { useRef, useState } from 'react';
import { guessPdfHeading, matchPdfProfile, pdfGrid, pdfLines } from '../../services/pdfGrid';
import IDFCBankParser from '../../services/IDFCBankParser';
import type { UnknownPdfError } from '../../services/idfcParser';
import {
  headingSignature, matchProfile, readStatement, statementFacts, toStatementRows, BANK_PROFILE_LIMITS,
  type BankLayout, type BankProfile, type Grid, type StatementRead,
} from '../../services/bankProfile';
import { listBankProfiles, saveBankProfile } from '../../services/bankProfileStore';
import type { StatementRow } from '../../services/statementImport';
import { ImportProblem, importErrorText } from '../../services/importErrors';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/firebase';
import { log } from '../../utils/log';
import { written } from '../hub/common';
import type { SetupDone, SetupStart } from './BankSetup';

export type SetupKind = 'Excel' | 'CSV' | 'PDF';

/** The statement being read with a set-up. */
export interface OwnBank {
  grid: Grid;
  header: number;
  layout: BankLayout;
  bank: string;
  kind: SetupKind;
  /** A PDF's sheet for another heading row (services/pdfGrid.ts). */
  regrid?: (header: number) => Grid;
  profile?: BankProfile;
  /** How the set-up was kept: an existing one matched, saved, waiting to sync, not saved, or no room. */
  kept: 'matched' | 'saved' | 'queued' | 'failed' | 'off' | 'full';
}

/** What the import lends the set-up: its stages, and where what's read goes. */
export interface SetupHost {
  setStage(stage: 'IDLE' | 'PROCESSING' | 'SETUP'): void;
  setError(error: string | null): void;
  progress(message: string): void;
  storeStatementMeta(opening: number | undefined, closing: number | undefined): void;
  setSource(source: { bank: string | null; format: SetupKind }): void;
  setStatementAccount(account: { bank: string; last4: string } | null): void;
  setNoAccountRead(none: boolean): void;
  setLegacyChoice(choice: null): void;
  setUnreadable(rows: number): void;
  stageForReview(rows: StatementRow[], label: string): Promise<void>;
}

export function useBankSetup(host: SetupHost) {
  const { user } = useAuth();
  const [setup, setSetup] = useState<SetupStart | null>(null);
  const [setupRun, setSetupRun] = useState(0);
  const [ownBank, setOwnBank] = useState<OwnBank | null>(null);
  const setupKind = useRef<SetupKind>('Excel');
  const setupRegrid = useRef<((header: number) => Grid) | undefined>(undefined);
  const bankProfiles = useRef<BankProfile[]>([]);

  const savedSetups = async (): Promise<BankProfile[]> => {
    const saved = user ? await listBankProfiles(db, user.uid).catch(e => { log.warn('Bank set-ups not read:', e?.message); return [] as BankProfile[]; }) : [];
    bankProfiles.current = saved;
    return saved;
  };

  const openSetup = (start: SetupStart) => {
    setSetup(start);
    setSetupRun(n => n + 1);
    host.setError(null);
    host.setStage('SETUP');
    window.scrollTo(0, 0);
  };

  /** The statement read with a set-up, into the review. */
  const stageOwnBank = async (s: OwnBank, read: StatementRead, last4: string | null) => {
    const p = read.proof;
    host.storeStatementMeta(p.opening ?? undefined, p.closing ?? undefined);
    host.setSource({ bank: s.bank, format: s.kind });
    host.setStatementAccount(last4 ? { bank: s.bank, last4 } : null);
    host.setNoAccountRead(!last4);
    host.setLegacyChoice(null);
    setOwnBank(s);
    await host.stageForReview(toStatementRows(read.rows),
      `Your ${s.profile?.name ?? s.bank} set-up${p.status === 'proved' ? ' · every row matches its balance' : ' (totals confirmed)'}`);
    host.setUnreadable(read.unreadable.length);
  };

  // An Excel or CSV statement with no table the built-in readers know: read
  // it with the set-up saved for its heading row, or set it up.
  const readOwnBank = async (file: File, kind: 'Excel' | 'CSV') => {
    host.progress('Looking for your set-up...');
    const grid = await IDFCBankParser.readGrid(file);
    setupKind.current = kind;
    setupRegrid.current = undefined;
    const found = matchProfile(grid, await savedSetups());
    if (found) {
      const read = readStatement(grid, found.header, found.profile);
      if (read.proof.status === 'proved' || read.proof.status === 'confirm') {
        await stageOwnBank({ grid, header: found.header, layout: found.profile, bank: found.profile.bank, kind, profile: found.profile, kept: 'matched' }, read, statementFacts(grid, found.header).last4);
        return;
      }
      openSetup({
        grid, header: found.header, layout: found.profile, bank: found.profile.bank, profile: found.profile,
        note: `This statement doesn't add up with your ${found.profile.name} set-up. Check the columns below; the change is saved to it.`,
      });
      return;
    }
    openSetup({ grid });
  };

  // A PDF from a bank with no layout here (from 1.11.0): its lines as a
  // sheet (services/pdfGrid.ts), read with the set-up saved for its heading
  // row, or set up. A PDF with no table falls back to the generic reader.
  const readOwnPdf = async (err: UnknownPdfError) => {
    host.progress('Looking for your set-up...');
    const lines = pdfLines(err.pages);
    const regrid = (header: number) => pdfGrid(lines, header);
    setupKind.current = 'PDF';
    setupRegrid.current = regrid;
    const found = matchPdfProfile(lines, await savedSetups());
    if (found) {
      const grid = regrid(found.header);
      const read = readStatement(grid, found.header, found.profile);
      if (read.proof.status === 'proved' || read.proof.status === 'confirm') {
        await stageOwnBank({ grid, header: found.header, layout: found.profile, bank: found.profile.bank, kind: 'PDF', regrid, profile: found.profile, kept: 'matched' }, read, statementFacts(grid, found.header).last4);
        return;
      }
      openSetup({
        grid, header: found.header, layout: found.profile, bank: found.profile.bank, profile: found.profile, regrid,
        note: `This statement doesn't add up with your ${found.profile.name} set-up. Check the columns below; the change is saved to it.`,
      });
      return;
    }
    const header = guessPdfHeading(lines);
    if (header !== -1) {
      openSetup({ grid: regrid(header), header, regrid });
      return;
    }
    // No table to set up: the generic reader, whose rows say to check them.
    const result = err.generic();
    if (!result || result.transactions.length === 0) {
      throw new ImportProblem("Couldn't find a table of transactions in this PDF. If your bank's net banking offers the statement as Excel or CSV, import that instead.");
    }
    host.storeStatementMeta(
      result.header.openingKnown ? result.header.openingBalance : undefined,
      result.header.closingKnown ? result.header.closingBalance : undefined,
    );
    host.setSource({ bank: null, format: 'PDF' });
    host.setStatementAccount(null);
    host.setNoAccountRead(true);
    await host.stageForReview(result.transactions, 'Generic PDF parser (verify amounts)');
  };

  // Use this set-up: save it (when asked) and read the statement with it.
  const finishSetup = async (r: SetupDone) => {
    if (!setup) return;
    // The sheet the set-up was made on: a PDF's is cut for its heading row.
    const { grid } = r;
    const signature = headingSignature(grid[r.header]);
    // The set-up being changed, or one already saved for this heading row.
    const existing = setup.profile ?? bankProfiles.current.find(p => p.signature === signature);
    let kept: OwnBank['kept'] = 'off';
    let profile: BankProfile | undefined;
    if (r.remember && user) {
      if (!existing && bankProfiles.current.length >= BANK_PROFILE_LIMITS.profiles) kept = 'full';
      else {
        try {
          const saved = saveBankProfile(db, user.uid, {
            ...(existing ? { id: existing.id, createdAt: existing.createdAt } : {}),
            name: existing && existing.bank === r.bank ? existing.name : r.bank,
            bank: r.bank,
            signature,
            ...r.layout,
          });
          profile = saved.profile;
          kept = await written(saved.done).catch(() => 'failed' as const);
          bankProfiles.current = [saved.profile, ...bankProfiles.current.filter(p => p.id !== saved.profile.id)];
        } catch (e: any) {
          log.warn('Bank set-up not saved:', e?.message);
          kept = 'failed';
        }
      }
    }
    setSetup(null);
    host.setStage('PROCESSING');
    host.progress('Reading with your set-up...');
    try {
      await stageOwnBank({ grid, header: r.header, layout: r.layout, bank: r.bank, kind: setupKind.current, regrid: setupRegrid.current, profile, kept }, r.read, r.last4);
    } catch (err: any) {
      log.warn('Reading with the set-up failed:', err?.message);
      host.setError(importErrorText(setupKind.current, err));
      host.setStage('IDLE');
    }
  };

  const cancelSetup = () => {
    setSetup(null);
    host.setStage('IDLE');
    host.setError(null);
  };

  // Change set-up, from the review: the same statement, the set-up's choices to start from.
  const changeSetup = () => {
    if (!ownBank) return;
    setupKind.current = ownBank.kind;
    setupRegrid.current = ownBank.regrid;
    openSetup({ grid: ownBank.grid, header: ownBank.header, layout: ownBank.layout, bank: ownBank.bank, profile: ownBank.profile, regrid: ownBank.regrid });
  };

  /** How the review names the set-up the statement was read with. */
  const setupLine = (): string => {
    if (!ownBank) return '';
    const name = ownBank.profile?.name ?? ownBank.bank;
    switch (ownBank.kept) {
      case 'matched': return `read with your ${name} set-up.`;
      case 'saved': return `read with your ${name} set-up, kept for its next statements.`;
      case 'queued': return `read with your ${name} set-up. It's kept once you're back online.`;
      case 'failed': return "read with this set-up. It couldn't be kept, so the next statement asks again.";
      case 'full': return `read with this set-up. You keep ${BANK_PROFILE_LIMITS.profiles} already: delete one from Banks you've set up, under Import's choices, to keep this one.`;
      default: return 'read with this set-up, not kept.';
    }
  };

  return {
    setup,
    setupRun,
    ownBank,
    readOwnBank,
    readOwnPdf,
    finishSetup,
    cancelSetup,
    changeSetup,
    setupLine,
    /** A statement the built-in readers read: no set-up behind it. */
    forget: () => setOwnBank(null),
    /** Starting over: no set-up open, none behind the review. */
    clear: () => { setOwnBank(null); setSetup(null); },
  };
}
