/**
 * A PDF statement as a sheet, for your own bank (from 1.11.0,
 * docs/PLAN_1.11.0.md): services/bankProfile.ts then sets it up, reads it
 * and proves it exactly as it does an Excel or CSV statement.
 *
 * pdf.js gives every piece of text with where it sits on the page. Pieces at
 * one height make a line, and every line is one row of the sheet, whatever
 * is chosen, so a row number always means the same line:
 *
 * - Above the heading row, a line is cut where its gaps are.
 * - The heading row's words, with a second line of heading under them
 *   ("Withdrawal" over "Amount"), give the table's columns. Only the heading
 *   row and that line make the heading, so a line above the table, which can
 *   carry a name or an account number, is never part of a saved set-up.
 * - Every line below is cut into those columns: a piece goes to the column
 *   it overlaps most (a long amount right-aligned under a short heading
 *   starts left of it), and a piece that runs across columns is split at
 *   its spaces.
 * - A line with no date and no amount belongs to the row next to it: below
 *   a row it continues it, above one (banks that centre a row's figures)
 *   it starts it. Where a run of such lines splits between two rows is where
 *   the widest gap is; when every gap is the same, the way most of the
 *   statement's rows go decides. Each piece joins the same column of its
 *   row, and the line itself is left blank.
 * - Page furniture is blanked: text repeated at the same height on two pages
 *   or more (the bank's address, "Page 2 of 5", a name at the top of every
 *   page), notes such as "This is a computer generated statement", the
 *   heading row repeated on later pages and everything above it there, and
 *   text too far from any row to belong to one. Nothing is removed, so row
 *   numbers hold.
 *
 * Pure functions on positioned text, so scripts/check-pdf-grid.mjs can test
 * them in Node.
 */
import type { PdfItem } from './bankPdfLayouts';
import { headingSignature, readAmount, readDay, type BankProfile, type Cell, type Grid } from './bankProfile';

export interface PdfLine {
  page: number;
  /** pdf.js's y: higher is further up the page. */
  y: number;
  /** Left to right. */
  items: PdfItem[];
}

interface Span { x0: number; x1: number; text: string }

/** Pieces this close in height are one line. */
const SAME_LINE = 2.5;

/** The pieces of each page as lines, top to bottom, page by page. */
export function pdfLines(pages: readonly (readonly PdfItem[])[]): PdfLine[] {
  const out: PdfLine[] = [];
  pages.forEach((items, page) => {
    const sorted = items.filter(it => it.text.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x);
    let current: PdfItem[] = [];
    let y = NaN;
    const flush = () => {
      if (current.length) out.push({ page, y, items: current.sort((a, b) => a.x - b.x) });
      current = [];
    };
    for (const it of sorted) {
      if (current.length && Math.abs(it.y - y) > SAME_LINE) flush();
      if (!current.length) y = it.y;
      current.push(it);
    }
    flush();
  });
  return out;
}

const median = (xs: number[]): number => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** A piece's width; pdf.js sometimes gives none. */
const widthOf = (it: PdfItem, charW: number): number => (it.w > 0 ? it.w : it.text.length * charW);

/** The usual width of a character on a line, in points. */
function charWidth(items: readonly PdfItem[]): number {
  const w = median(items.filter(it => it.w > 0 && it.text.length > 0).map(it => it.w / it.text.length));
  return Number.isFinite(w) && w > 0 ? w : 4.5;
}

/** Joins two pieces' text: a space unless they touch (some PDFs place each letter on its own). */
const join = (a: string, b: string, gap: number, charW: number): string =>
  !a ? b : !b ? a : gap > charW * 0.15 ? `${a} ${b}` : `${a}${b}`;

/** A line's pieces as cells, cut where the gaps are wider than a space. */
function gapCells(items: readonly PdfItem[]): Span[] {
  const charW = charWidth(items);
  const gap = Math.max(3, charW * 1.2);
  const cells: Span[] = [];
  let cur: Span | null = null;
  for (const it of [...items].sort((a, b) => a.x - b.x)) {
    const x1 = it.x + widthOf(it, charW);
    if (cur && it.x - cur.x1 <= gap) {
      cur.text = join(cur.text, it.text.trim(), it.x - cur.x1, charW);
      cur.x1 = Math.max(cur.x1, x1);
    } else {
      cur = { x0: it.x, x1, text: it.text.trim() };
      cells.push(cur);
    }
  }
  return cells;
}

// ── What a piece of text is ─────────────────────────────────────────────────

/** An amount as statements print one: with paise ("1,23,456.78", "500.00 Cr"). */
const MONEY_TEXT = /^\(?[-+]?\s*(?:₹|rs\.?|inr)?\s*[-+]?\d[\d,]*\.\d{2}\)?\s*-?\s*\(?(?:cr|dr)?\.?\)?$/i;
const isMoney = (s: string): boolean => MONEY_TEXT.test(s.trim()) && readAmount(s.trim()) !== null;
const isDate = (s: string): boolean => {
  const t = s.trim();
  return t.length <= 24 && /\d/.test(t) && (readDay(t, 'dmy') !== null || readDay(t, 'mdy') !== null);
};
/** A row of the table: a date or an amount in it. */
const isDataRow = (cells: readonly string[]): boolean => cells.some(c => c !== '' && (isMoney(c) || isDate(c)));

/** Notes banks print inside the table's area. */
const FURNITURE = /^(page\s*(no\.?\s*)?#|page #|#\s*of\s*#|statement generated|this is a (computer|system)|computer generated|end of (the )?statement|\*{3,}|-{3,}|continued|contd)/i;

/** Text compared across pages: lower case, any run of digits as #. */
const furnitureKey = (s: string): string => s.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

// ── The heading row ─────────────────────────────────────────────────────────

/** Height between lines, as most of the statement spaces them. */
function lineGap(lines: readonly PdfLine[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].page !== lines[i - 1].page) continue;
    const g = lines[i - 1].y - lines[i].y;
    if (g > SAME_LINE && g < 40) gaps.push(g);
  }
  const g = median(gaps);
  return Number.isFinite(g) ? g : 12;
}

const WORDY = /\p{L}/u;
/** Words a heading's second line is made of. */
const HEADING_PART = /^\(?(date|dt|amount|amt\.?|no\.?|number|balance|bal\.?|inr|rs\.?|₹|cr|dr|dr\s*\/\s*cr|cr\s*\/\s*dr|details|description|narration|particulars|type|ref\.?|reference|value|withdrawals?|deposits?|debits?|credits?|in|out)\)?\.?$/i;

/**
 * The heading row's cells, with the line under it when that's more heading
 * ("Withdrawal" / "Amount"): short words only, no date or amount, close
 * under the heading's words. `merged` is that line, or null.
 */
export function headingCells(lines: readonly PdfLine[], h: number, gap = lineGap(lines)): { cells: Span[]; merged: number | null } {
  const line = lines[h];
  if (!line) return { cells: [], merged: null };
  const cells = gapCells(line.items).map(c => ({ ...c }));
  const next = lines[h + 1];
  if (!next || next.page !== line.page || line.y - next.y > gap * 1.7 || cells.length < 2) return { cells, merged: null };
  const under = gapCells(next.items);
  // Headings are a few short words, never digits: "Amt.", "(INR)", "No.".
  const short = under.every(c => WORDY.test(c.text) && !/\d/.test(c.text) && c.text.split(/\s+/).length <= 3 && c.text.length <= 20);
  if (!short || under.length === 0) return { cells, merged: null };
  const charW = charWidth(line.items);
  const under1 = (u: Span) => cells.findIndex(c => Math.min(c.x1 + charW, u.x1) - Math.max(c.x0 - charW, u.x0) > 0);
  // Under two of the heading's words or more, or heading words themselves; a
  // description's first line sits under one and reads like one.
  const columns = new Set(under.map(under1).filter(k => k !== -1));
  if (columns.size < 2 && !under.every(u => HEADING_PART.test(u.text))) return { cells, merged: null };
  const out = [...cells];
  for (const u of under) {
    let best = -1;
    let most = 0;
    out.forEach((c, i) => {
      const overlap = Math.min(c.x1 + charW, u.x1) - Math.max(c.x0 - charW, u.x0);
      if (overlap > most) { most = overlap; best = i; }
    });
    if (best !== -1) {
      const c = out[best];
      out[best] = { x0: Math.min(c.x0, u.x0), x1: Math.max(c.x1, u.x1), text: `${c.text} ${u.text}` };
    } else {
      // A heading only on the second line: a column of its own.
      out.push({ ...u });
      out.sort((a, b) => a.x0 - b.x0);
    }
  }
  return { cells: out, merged: h + 1 };
}

/** The signature a line would have as the heading row ('' for none). */
export function headingSignatureAt(lines: readonly PdfLine[], h: number, gap = lineGap(lines)): string {
  return headingSignature(headingCells(lines, h, gap).cells.map(c => c.text));
}

// ── Lines into the heading's columns ────────────────────────────────────────

/**
 * Where one column ends and the next starts: in the widest stretch between
 * their headings' middles that the fewest pieces of the table cross. A date
 * wider than its heading, or an amount right-aligned under a short one,
 * still falls in its own column; where nothing settles it, halfway.
 */
function columnBounds(cols: readonly Span[], lines: readonly PdfLine[]): number[] {
  // The table's rows only (a date or an amount on the line): a note or a
  // footer running under several columns says nothing about where they part.
  const rowsOnly = lines.filter(l => l.items.some(it => isMoney(it.text) || isDate(it.text)));
  const pieces: [number, number][] = [];
  for (const l of rowsOnly.length ? rowsOnly : lines) {
    const charW = charWidth(l.items);
    for (const it of l.items) pieces.push([it.x, it.x + widthOf(it, charW)]);
  }
  const bounds: number[] = [];
  for (let i = 0; i + 1 < cols.length; i++) {
    const lo = (cols[i].x0 + cols[i].x1) / 2;
    const hi = (cols[i + 1].x0 + cols[i + 1].x1) / 2;
    if (!(hi > lo)) { bounds.push((lo + hi) / 2); continue; }
    // How many pieces cover each stretch between lo and hi.
    const events: [number, number][] = [];
    for (const [a, z] of pieces) {
      const s = Math.max(a, lo);
      const e = Math.min(z, hi);
      if (e > s) events.push([s, 1], [e, -1]);
    }
    events.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    let cover = 0;
    let from = lo;
    let best = { cover: Infinity, width: -1, mid: (lo + hi) / 2 };
    const consider = (to: number) => {
      const width = to - from;
      if (width <= 0) return;
      if (cover < best.cover || (cover === best.cover && width > best.width)) best = { cover, width, mid: (from + to) / 2 };
    };
    for (const [x, d] of events) {
      consider(x);
      from = Math.max(from, x);
      cover += d;
    }
    consider(hi);
    bounds.push(best.mid);
  }
  return bounds;
}

/** A line cut into the heading's columns, at these bounds (columnBounds). */
function cutLine(items: readonly PdfItem[], cols: readonly Span[], b: readonly number[]): string[] {
  const n = cols.length;
  if (n === 0) return [];
  const lo = (k: number) => (k === 0 ? -Infinity : b[k - 1]);
  const hi = (k: number) => (k === n - 1 ? Infinity : b[k]);
  const charW = charWidth(items);
  const parts: { x0: number; x1: number; text: string; col: number }[] = [];
  const place = (x0: number, x1: number, text: string) => {
    let col = 0;
    let most = -Infinity;
    for (let k = 0; k < n; k++) {
      const overlap = Math.min(x1, hi(k)) - Math.max(x0, lo(k));
      if (overlap > most) { most = overlap; col = k; }
    }
    parts.push({ x0, x1, text, col });
  };
  for (const it of items) {
    const text = it.text.trim();
    const w = widthOf(it, charW);
    const x1 = it.x + w;
    // A piece across two columns or more, with spaces: each word on its own.
    let spans = 0;
    for (let k = 0; k < n; k++) if (Math.min(x1, hi(k)) - Math.max(it.x, lo(k)) > charW) spans++;
    if (spans > 1 && /\s/.test(text)) {
      const per = w / Math.max(1, it.text.length);
      const re = /\S+/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(it.text)) !== null) {
        const x0 = it.x + m.index * per;
        place(x0, x0 + m[0].length * per, m[0]);
      }
    } else {
      place(it.x, x1, text);
    }
  }
  const cells: string[] = Array(n).fill('');
  const ends: number[] = Array(n).fill(-Infinity);
  for (const p of parts.sort((a, c) => a.x0 - c.x0)) {
    cells[p.col] = join(cells[p.col], p.text, p.x0 - ends[p.col], charW);
    ends[p.col] = Math.max(ends[p.col], p.x1);
  }
  return cells;
}

// ── The sheet ───────────────────────────────────────────────────────────────

/**
 * The statement as a sheet with line `h` as its heading row: one row per
 * line, the lines above cut at their gaps, the heading row's cells, and the
 * table below in the heading's columns, with descriptions joined to their
 * rows and page furniture blanked.
 */
export function pdfGrid(lines: readonly PdfLine[], h: number): Grid {
  const gap = lineGap(lines);
  const rows: string[][] = lines.map(() => []);
  if (!lines[h]) return rows;
  const { cells: head, merged } = headingCells(lines, h, gap);

  for (let i = 0; i < h; i++) rows[i] = gapCells(lines[i].items).map(c => c.text);
  rows[h] = head.map(c => c.text);
  const table = lines.filter((_, i) => i > h && i !== merged);
  const bounds = columnBounds(head, table);
  for (let i = h + 1; i < lines.length; i++) if (i !== merged) rows[i] = cutLine(lines[i].items, head, bounds);

  const blank = (i: number) => { rows[i] = []; };
  const below = (i: number) => i > h && i !== merged;
  const hasMoney = (i: number) => rows[i].some(c => c !== '' && isMoney(c));
  const isEmpty = (i: number) => rows[i].every(c => c === '');

  // Notes anywhere in the table, and text repeated at the same height on
  // pages enough (two, or half of them from three on) above a page's first
  // row or below its last, a line or more away from them: page furniture.
  // Counted before anything is blanked.
  const firstRow = new Map<number, number>();
  const lastRow = new Map<number, number>();
  for (let i = h + 1; i < lines.length; i++) {
    if (!below(i) || !isDataRow(rows[i])) continue;
    const p = lines[i].page;
    if (!firstRow.has(p)) firstRow.set(p, i);
    lastRow.set(p, i);
  }
  const outside = (i: number): boolean => {
    const p = lines[i].page;
    const first = firstRow.get(p);
    const last = lastRow.get(p);
    if (first === undefined || last === undefined) return true;
    if (i < first) return lines[i].y - lines[first].y > gap * 1.5;
    if (i > last) return lines[last].y - lines[i].y > gap * 1.5;
    return false;
  };
  const keyOf = (i: number) => `${furnitureKey(rows[i].join(' '))}@${Math.round(lines[i].y / 3)}`;
  // Pages a text is seen on at a height: off the table's rows, and anywhere.
  const seenOff = new Map<string, Set<number>>();
  const seenAll = new Map<string, Set<number>>();
  const note = (map: Map<string, Set<number>>, key: string, page: number) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key)!.add(page);
  };
  const pages = new Set<number>();
  for (let i = h + 1; i < lines.length; i++) {
    if (!below(i)) continue;
    pages.add(lines[i].page);
    if (isEmpty(i) || hasMoney(i)) continue;
    note(seenAll, keyOf(i), lines[i].page);
    if (outside(i)) note(seenOff, keyOf(i), lines[i].page);
  }
  const enough = pages.size >= 3 ? Math.max(2, Math.ceil(pages.size / 2)) : 2;
  const furniture: number[] = [];
  for (let i = h + 1; i < lines.length; i++) {
    if (!below(i) || isEmpty(i) || hasMoney(i) || looksLikeHeading(lines[i])) continue;
    const off = seenOff.get(keyOf(i))?.size ?? 0;
    // A footer on nearly every page, even where the table reaches it.
    const all = seenAll.get(keyOf(i))?.size ?? 0;
    if (FURNITURE.test(furnitureKey(rows[i].join(' '))) || (outside(i) && off >= enough) || (all >= 3 && all >= pages.size * 0.8)) furniture.push(i);
  }

  // The heading row again on later pages (its own line, whatever is under
  // it), and everything above it on that page.
  const own = headingSignature(gapCells(lines[h].items).map(c => c.text));
  if (own) {
    for (let i = h + 1; i < lines.length; i++) {
      if (lines[i].page === lines[h].page || !below(i)) continue;
      if (headingSignature(gapCells(lines[i].items).map(c => c.text)) !== own) continue;
      for (let j = i; j > h && lines[j].page === lines[i].page; j--) blank(j);
      if (merged !== null && lines[i + 1]?.page === lines[i].page) blank(i + 1);
    }
  }
  for (const i of furniture) blank(i);

  joinDescriptions(lines, rows, h, gap);
  return rows;
}

/**
 * Lines with no date and no amount, joined to the row they belong to (see
 * the top of the file); lines too far from any row are blanked.
 */
function joinDescriptions(lines: readonly PdfLine[], rows: string[][], h: number, gap: number): void {
  const far = gap * 2.5;
  // A line that reads like a heading row stays as it is, joined to nothing,
  // so it can still be chosen when another line was taken for the heading.
  const kinds = rows.map((r, i) => (r.every(c => c === '') ? 'blank' : isDataRow(r) ? 'data' : i > h && looksLikeHeading(lines[i]) ? 'head' : 'text'));
  const shown: number[] = [];
  for (let i = h + 1; i < lines.length; i++) if (kinds[i] !== 'blank') shown.push(i);

  // Runs of text lines on one page, with the rows just above and below them there.
  interface Run { lines: number[]; up: number | null; down: number | null }
  const runs: Run[] = [];
  for (let k = 0; k < shown.length;) {
    if (kinds[shown[k]] !== 'text') { k++; continue; }
    const start = k;
    const page = lines[shown[k]].page;
    while (k < shown.length && kinds[shown[k]] === 'text' && lines[shown[k]].page === page) k++;
    const before = start > 0 ? shown[start - 1] : null;
    const after = k < shown.length ? shown[k] : null;
    runs.push({
      lines: shown.slice(start, k),
      up: before !== null && kinds[before] === 'data' && lines[before].page === page ? before : null,
      down: after !== null && kinds[after] === 'data' && lines[after].page === page ? after : null,
    });
  }

  // How many of a run's lines go to the row above (the rest go below), where
  // the gaps settle it: the widest gap is between two rows.
  let upVotes = 0;
  let downVotes = 0;
  const settled = runs.map(r => {
    if (r.up === null || r.down === null) return null;
    const ys = [lines[r.up].y, ...r.lines.map(i => lines[i].y), lines[r.down].y];
    const gaps = ys.slice(1).map((y, k) => ys[k] - y);
    const widest = Math.max(...gaps);
    if (widest - Math.min(...gaps) < gap * 0.25) return null;
    const split = gaps.indexOf(widest);
    if (split > 0) upVotes++;
    if (split < r.lines.length) downVotes++;
    return split;
  });
  // Most banks continue a description under its row.
  const continuesBelow = upVotes >= downVotes;

  const lastRowBefore = (page: number): number | null => {
    for (let i = lines.length - 1; i > h; i--) if (lines[i].page < page && kinds[i] === 'data') return i;
    return null;
  };
  /**
   * Joins a line to a row, piece by piece, unless a piece would spoil one of
   * its figures (text after an amount or a date that's no longer one): then
   * the line isn't the row's (an address under the table, a note) and is
   * blanked.
   */
  const attach = (line: number, to: number | null, before: boolean) => {
    if (to !== null) {
      const target = rows[to];
      const joined = rows[line].map((t, k) => {
        const was = target[k] ?? '';
        if (!t) return was;
        return before ? `${t} ${was}`.trim() : `${was} ${t}`.trim();
      });
      const spoils = rows[line].some((t, k) => {
        const was = target[k] ?? '';
        if (!t || !was) return false;
        if (isMoney(was)) return !(isMoney(joined[k]) || /^(cr|dr)\.?$/i.test(t));
        if (isDate(was)) return !isDate(joined[k]);
        return false;
      });
      if (!spoils) rows[to] = joined;
    }
    rows[line] = [];
  };
  /** Joins lines to a row in a chain, each within reach of the one before; the rest are blanked. */
  const chain = (ls: number[], to: number | null, before: boolean, fromY: number | null) => {
    let y = fromY;
    let reach = to !== null;
    for (const i of ls) {
      if (y !== null && Math.abs(y - lines[i].y) > far) reach = false;
      attach(i, reach ? to : null, before);
      y = lines[i].y;
    }
  };

  runs.forEach((r, n) => {
    let split = settled[n];
    if (split === null) {
      if (r.up !== null && r.down !== null) split = continuesBelow ? r.lines.length : 0;
      else if (r.up !== null) split = r.lines.length;
      else if (r.down !== null) {
        // The top of a page, before its first row. Where the statement never
        // puts a description over its figures, the last row of the page
        // before continues here; otherwise the lines close over the row are
        // its own, and any before a wider gap continue the page before's.
        const prev = lastRowBefore(lines[r.lines[0]].page);
        let k = r.lines.length;
        if (prev === null) k = 0;
        else if (downVotes > 0) {
          let y = lines[r.down].y;
          while (k > 0 && lines[r.lines[k - 1]].y - y <= gap * 1.2) { k--; y = lines[r.lines[k]].y; }
        }
        chain(r.lines.slice(0, k), prev, false, null);
        chain(r.lines.slice(k).reverse(), r.down, true, lines[r.down].y);
        return;
      } else {
        // A page with no rows (notes, a disclaimer): no row's.
        r.lines.forEach(i => attach(i, null, false));
        return;
      }
    }
    const ups = r.lines.slice(0, split);
    const downs = r.lines.slice(split).reverse();
    chain(ups, r.up, false, r.up === null ? null : lines[r.up].y);
    chain(downs, r.down, true, r.down === null ? null : lines[r.down].y);
  });
}

// ── Finding the heading row ─────────────────────────────────────────────────

const HEADING_WORDS: [string, RegExp][] = [
  ['date', /\bdate\b|\bdt\b/],
  ['text', /narration|particulars|description|details|remarks|\bdesc\b/],
  ['money', /withdrawal|deposit|\bdebits?\b|\bcredits?\b|\bamount\b|\bamt\b|^dr$|^cr$/],
  ['balance', /balance|\bbal\b/],
];

/** How many kinds of column a line's words name (date, description, money, balance). */
function headingKinds(cells: readonly Span[]): number {
  const kinds = new Set<string>();
  for (const c of cells) {
    const t = c.text.toLowerCase();
    for (const [kind, re] of HEADING_WORDS) if (re.test(t)) kinds.add(kind);
  }
  return kinds.size;
}

/** A line naming three kinds of column or more, in three cells or more. */
function looksLikeHeading(line: PdfLine): boolean {
  const cells = gapCells(line.items);
  return cells.length >= 3 && headingKinds(cells) >= 3;
}

/** How far down the statement the heading row is looked for. */
const SEARCH_LINES = 200;

/**
 * The likely heading row: the first line naming three kinds of column or
 * more, with a row of the table (a date and an amount) within a few lines
 * under it. -1 when no line looks like one: not a table to set up.
 */
export function guessPdfHeading(lines: readonly PdfLine[]): number {
  const gap = lineGap(lines);
  for (let h = 0; h < Math.min(lines.length, SEARCH_LINES); h++) {
    const { cells, merged } = headingCells(lines, h, gap);
    if (cells.length < 3 || headingKinds(cells) < 3) continue;
    const from = (merged ?? h) + 1;
    const near = lines.slice(from, from + 6);
    const bounds = columnBounds(cells, near);
    for (const line of near) {
      const row = cutLine(line.items, cells, bounds);
      if (row.some(isDate) && row.some(isMoney)) return h;
    }
  }
  return -1;
}

/** The saved set-up whose heading row is in this PDF (the latest changed, if two are), and where. */
export function matchPdfProfile<P extends Pick<BankProfile, 'signature' | 'updatedAt'>>(
  lines: readonly PdfLine[],
  profiles: readonly P[],
): { profile: P; header: number } | null {
  if (!profiles.length) return null;
  const gap = lineGap(lines);
  const latest = [...profiles].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const wanted = new Set(latest.map(p => p.signature));
  for (let h = 0; h < Math.min(lines.length, SEARCH_LINES); h++) {
    if (lines[h].items.length < 2) continue;
    const signature = headingSignatureAt(lines, h, gap);
    if (!signature || !wanted.has(signature)) continue;
    const profile = latest.find(p => p.signature === signature)!;
    return { profile, header: h };
  }
  return null;
}

/** All of a sheet's text, for the facts above the heading (bankFromText) when there's no heading. */
export const pdfText = (lines: readonly PdfLine[]): string =>
  lines.map(l => l.items.map(it => it.text).join(' ')).join('\n');

export type { Cell };
