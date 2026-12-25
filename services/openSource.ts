/**
 * The open-source software in the app, for Account → About → Open-source
 * software (1.15.2). Many licences ask that their text and the copyright
 * notice go along with the software. The lists are assets/open-source/, made
 * by scripts/open-source.py from what's really shipped. No React:
 * scripts/check-open-source.mjs runs this in Node.
 */
export interface OpenSourcePart {
  name: string;
  /** Its packages or libraries, by their own names. */
  holds: string[];
  /** A key of licences.json. */
  licence: string;
  copyright: string;
  url: string;
  note?: string;
}
export interface Licence { name: string; text: string }
export type OpenSourceLists = Record<'app' | 'android' | 'iphone' | 'site', OpenSourcePart[]>;
export interface LicenceGroup extends Licence { id: string; parts: OpenSourcePart[] }

/** What's in this app: its own code everywhere, and on a phone that phone's libraries too. By licence, in the order of licences.json. */
export function noticesFor(platform: string, lists: OpenSourceLists, licences: Record<string, Licence>): LicenceGroup[] {
  const phone = platform === 'android' ? lists.android : platform === 'ios' ? lists.iphone : [];
  const parts = new Map([...lists.app, ...phone].map(p => [`${p.name} ${p.copyright}`, p]));
  return Object.entries(licences)
    .map(([id, licence]) => ({
      id,
      ...licence,
      parts: [...parts.values()].filter(p => p.licence === id).sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter(g => g.parts.length > 0);
}

/** assets/open-source/google-android.txt in its parts: the names under the Apache License alone, and each other notice whole. */
export function googleNotices(file: string): { apache: string[]; notices: { name: string; text: string }[] } {
  const [top, ...rest] = file.split(/\n={78}\n(.+)\n={78}\n/);
  const notices = rest.flatMap((name, i) => (i % 2 === 0 ? [{ name, text: rest[i + 1].trim() }] : []));
  return { apache: top.split('\n').filter(l => /^ {2}\S/.test(l)).map(l => l.trim()), notices };
}
