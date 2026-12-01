/**
 * A statement opened in Wall-ette from another app (from 1.13.0).
 *
 * iPhone: Files, Mail, WhatsApp and the like offer Wall-ette for PDF, Excel
 * and CSV files (CFBundleDocumentTypes in ios/App/App/Info.plist). iOS copies
 * the file into the app's Documents/Inbox and opens the app with its file://
 * address, which @capacitor/app passes on (getLaunchUrl at launch, appUrlOpen
 * while it runs; App.tsx).
 * Android: Open with or Share → Wall-ette from any app (AndroidManifest.xml).
 * MainActivity copies the file into the app's cache (IncomingStatement.java)
 * and PaymentAlertsPlugin hands its file:// address over.
 *
 * Either way it waits for sign-in and the lock (App.tsx), then the import
 * screen takes it as if it had been chosen there (components/import/
 * useImport.ts). The copy is deleted once read: like a picked file, the
 * statement is read on the phone and never uploaded or kept. The web app has
 * its file picker only.
 *
 * statementFromUrl has no imports, so scripts/check-open-in.mjs can test it.
 */

/** The file types a statement can come in, by extension. */
export const STATEMENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv',
};

/** Bigger than any statement: a file this size is turned down unread. */
export const MAX_STATEMENT_BYTES = 25 * 1024 * 1024;

export interface IncomingStatement {
  /** Its file:// address on the phone. */
  url: string;
  /** Its file name, as the import screen shows it. */
  name: string;
}

/** A statement at a file:// address: a .pdf, .xlsx, .xls or .csv file. Anything else is null. */
export function statementFromUrl(url: string | null | undefined): IncomingStatement | null {
  if (typeof url !== 'string' || !/^file:\/\//i.test(url)) return null;
  const path = url.split(/[?#]/)[0];
  let name = path.slice(path.lastIndexOf('/') + 1);
  try { name = decodeURIComponent(name); } catch { /* keeps it as written */ }
  const ext = /\.([a-z]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  return name && ext in STATEMENT_TYPES ? { url, name } : null;
}

let pending: IncomingStatement | null = null;
// A launch can report the same file twice in a moment (iOS: the launch
// address and its event): once is enough. The same name opened again later,
// which gets the same address, counts again.
const lastSeen = new Map<string, number>();
const REPEAT_MS = 10_000;
const listeners = new Set<() => void>();

export function setIncomingStatement(statement: IncomingStatement, now = Date.now()): void {
  const last = lastSeen.get(statement.url);
  if (last !== undefined && now - last < REPEAT_MS) return;
  lastSeen.set(statement.url, now);
  pending = statement;
  listeners.forEach(f => f());
}

/** The statement waiting for the import screen, if any. */
export const incomingStatement = (): IncomingStatement | null => pending;

export function onIncomingStatement(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const fromBase64 = (data: string): Uint8Array => {
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

/**
 * Reads the waiting statement as a File for the import screen, then deletes
 * the phone's copy. Null when none is waiting; throws, in the app's words,
 * when it can't be read.
 */
export async function takeIncomingStatement(): Promise<File | null> {
  const statement = pending;
  if (!statement) return null;
  pending = null;
  listeners.forEach(f => f());
  const { Filesystem } = await import('@capacitor/filesystem');
  try {
    const { size } = await Filesystem.stat({ path: statement.url });
    if (size > MAX_STATEMENT_BYTES) {
      throw new Error(`${statement.name} is too big for a statement (over 25 MB). Choose the statement itself.`);
    }
    const { data } = await Filesystem.readFile({ path: statement.url });
    const bytes = typeof data === 'string' ? fromBase64(data) : new Uint8Array(await data.arrayBuffer());
    const ext = /\.([a-z]+)$/i.exec(statement.name)?.[1]?.toLowerCase() ?? 'pdf';
    return new File([bytes], statement.name, { type: STATEMENT_TYPES[ext] ?? '' });
  } catch (e) {
    if (e instanceof Error && e.message.includes('too big')) throw e;
    throw new Error(`Couldn't open ${statement.name}. Choose it again from the import screen.`);
  } finally {
    Filesystem.deleteFile({ path: statement.url }).catch(() => { /* gone already */ });
  }
}
