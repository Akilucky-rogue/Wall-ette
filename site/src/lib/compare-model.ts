import { longDate } from "./utils";

/** The day we last read an app's price on its own pages, and the day by which we had read all the rest (ISO dates). */
export type Checked = { price: string; details: string };

export type ComparisonApp = {
  id: string;
  name: string;
  kind: string;
  origin: string;
  countries: string;
  india: string;
  tracking: string;
  storage: string;
  platforms: string;
  price: string;
  trial: string;
  features: string;
  fit: string;
  caveat: string;
  /** Not on Wall·ette's own column: its facts are this site's. */
  checked?: Checked;
  /** The first is where "Official site" goes. */
  sources: { label: string; url: string }[];
  status?: "discontinued" | "unverified";
};

/** Wall·ette always occupies the first column; peers must be distinct. */
export function comparisonSelection(ids: readonly string[], first?: string, second?: string): [string, string] {
  const fallback = ids[0] ?? "";
  const a = first && ids.includes(first) ? first : fallback;
  const b = second && ids.includes(second) && second !== a ? second : ids.find(id => id !== a) ?? "";
  return [a, b];
}

export function checkedLine({ price, details }: Checked): string {
  return price === details ? `Checked on ${longDate(price)}.` : `Price checked on ${longDate(price)}, everything else on ${longDate(details)}.`;
}
