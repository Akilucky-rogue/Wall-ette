// Where prices come from (1.15.0), and reading what they send. Pure: the
// fetching is fetchPrices.ts; scripts/check-prices.mjs reads made-up copies.
//
//   - Mutual funds, by ISIN: mf.captnemo.in's NAV (the latest and every
//     day's before it, from AMFI's daily NAVs; open to browsers), or AMFI's
//     own NAVAll.txt (every scheme's latest NAV; phones only, as AMFI's site
//     doesn't let browsers read it).
//   - Shares, ETFs, bonds and sovereign gold bonds, by ISIN: BSE's daily
//     equity bhavcopy (UDiFF CSV, with each security's ISIN and close;
//     phones only).

/** A fund's NAVs from mf.captnemo.in: its latest, and each day's. */
export const captnemoUrl = (isin: string) => `https://mf.captnemo.in/nav/${encodeURIComponent(isin)}`;
export const AMFI_NAV_URL = 'https://portal.amfiindia.com/spages/NAVAll.txt';
/** BSE's equity bhavcopy for a trading day (UDiFF, from July 2024). */
export const bseBhavcopyUrl = (day: string) => `https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_${day.replace(/-/g, '')}_F_0000.CSV`;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS: Readonly<Record<string, string>> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

/** "03-Dec-2026", "03-12-2026", "20261203" or "2026-12-03" → "2026-12-03". */
export function isoDay(s: string): string | null {
  const t = s.trim();
  if (DAY.test(t)) return t;
  let m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(t);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`;
  m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

const price = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** mf.captnemo.in's answer: { ISIN, nav, date, historical_nav: [[day, nav], …] } → day → NAV. */
export function readCaptnemo(json: unknown, from = '0000-00-00'): Record<string, number> {
  const out: Record<string, number> = {};
  if (!json || typeof json !== 'object') return out;
  const r = json as Record<string, unknown>;
  if (Array.isArray(r.historical_nav)) {
    for (const pair of r.historical_nav) {
      if (!Array.isArray(pair)) continue;
      const day = typeof pair[0] === 'string' ? isoDay(pair[0]) : null;
      const nav = price(pair[1]);
      if (day && nav && day >= from) out[day] = nav;
    }
  }
  const day = typeof r.date === 'string' ? isoDay(r.date) : null;
  const nav = price(r.nav);
  if (day && nav && day >= from) out[day] = nav;
  return out;
}

/** AMFI's NAVAll.txt: "code;ISIN growth;ISIN reinvestment;name;NAV;03-Dec-2026" → ISIN → [day, NAV], for the ISINs asked. */
export function readAmfiNavAll(text: string, wanted: ReadonlySet<string>): Record<string, [string, number]> {
  const out: Record<string, [string, number]> = {};
  for (const line of text.split(/\r?\n/)) {
    const parts = line.split(';');
    if (parts.length < 6) continue;
    const nav = price(parts[4]);
    const day = isoDay(parts[5]);
    if (!nav || !day) continue;
    for (const isin of [parts[1], parts[2]].map(x => x.trim())) if (wanted.has(isin)) out[isin] = [day, nav];
  }
  return out;
}

/** A CSV line's cells, with quoted cells kept whole. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted; }
    else if (c === ',' && !quoted) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map(x => x.trim());
}

/** BSE's UDiFF bhavcopy: the trading day, and each ISIN's close (the columns found by their names). */
export function readBhavcopy(csv: string, wanted: ReadonlySet<string>): { day: string | null; closes: Record<string, number> } {
  const lines = csv.split(/\r?\n/).filter(l => l.trim());
  const closes: Record<string, number> = {};
  if (!lines.length) return { day: null, closes };
  const head = cells(lines[0]).map(h => h.toLowerCase());
  const at = (...names: string[]) => head.findIndex(h => names.includes(h));
  const iIsin = at('isin', 'isin_code', 'isin code');
  const iClose = at('clspric', 'close', 'close_price', 'closeprice');
  const iDay = at('traddt', 'trade_date', 'tradedate', 'bizdt');
  if (iIsin < 0 || iClose < 0) return { day: null, closes };
  let day: string | null = null;
  for (const line of lines.slice(1)) {
    const c = cells(line);
    const isin = c[iIsin];
    if (!wanted.has(isin)) continue;
    const close = price(c[iClose]);
    if (close) closes[isin] = close;
    if (!day && iDay >= 0) day = isoDay(c[iDay] ?? '');
  }
  if (!day && iDay >= 0 && lines[1]) day = isoDay(cells(lines[1])[iDay] ?? '');
  return { day, closes };
}
