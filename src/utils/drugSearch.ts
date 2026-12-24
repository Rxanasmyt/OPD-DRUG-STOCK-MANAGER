import type { Med } from '../types';

// One drug search for every box in the app. The old test — "does the name contain exactly what was typed" — failed for 195 of the 263 live drugs when someone
// typed name + strength ("amlodipine 10"), because the names carry a form, a salt or the strength in front. Now every typed word must be found somewhere in the
// drug (name, code, shelf codes, warehouse code), in any order; when nothing at all matches, a letter or two of misspelling is forgiven.

type Fields = Pick<Med, 'name' | 'code'> & Partial<Pick<Med, 'bin' | 'binIpd' | 'binSub' | 'whCode'>>;
/** lower case, "500mg" → "500 mg", punctuation → spaces; a decimal point inside a number stays */
const norm = (s: string) => s.toLowerCase()
  .replace(/(\d)([a-z\u0e00-\u0e7f])/g, '$1 $2').replace(/([a-z\u0e00-\u0e7f])(\d)/g, '$1 $2')
  .replace(/(\d),(?=\d{3})/g, '$1').replace(/\.(?!\d)/g, ' ').replace(/(^|\D)\.(?=\d)/g, '$1 ').replace(/[^a-z0-9.\u0e00-\u0e7f]+/g, ' ').trim();

interface Hay { raw: string; text: string; words: string[]; name: string }
const cache = new WeakMap<object, Hay>();
function hayOf(m: Fields): Hay {
  const had = cache.get(m);
  if (had) return had;
  const raw = [m.name, m.code, m.bin, m.binIpd, m.binSub, m.whCode].filter(Boolean).join('\n').toLowerCase();
  const text = ' ' + norm(raw) + ' ';
  const h = { raw, text, words: text.trim().split(' '), name: norm(m.name) };
  cache.set(m, h);
  return h;
}

/** Edits (insert, delete, replace, swap of neighbours) between two short words, giving up above `max`. */
function edits(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2: number[] = [], p1 = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(p1[j]! + 1, row[j - 1]! + 1, p1[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2]! + 1);
      row.push(v);
    }
    p2 = p1; p1 = row;
  }
  return p1[b.length]!;
}

// A number must start a number ("5" finds 5 mg and 500 mg, not 25 mg); a word may sit anywhere ("statin" finds simvastatin).
const hasWord = (h: Hay, t: string) => h.text.includes(/^\d/.test(t) ? ' ' + t : t);
function nearWord(h: Hay, t: string): boolean {
  if (hasWord(h, t)) return true;
  if (!/^[a-z]{4,}$/.test(t)) return false;
  const max = t.length >= 8 ? 2 : 1;
  // the typed word may be only the beginning of the name, so compare with the same length of it, give or take one letter
  return h.words.some((w) => w.length >= 4 && [t.length - 1, t.length, t.length + 1].some((n) => n <= w.length + 1 && edits(t, w.slice(0, n), max) <= max));
}

export interface DrugSearch<T> { active: boolean; /** nothing matched as typed: these are near spellings */ fuzzy: boolean; has: (m: T) => boolean; /** higher = better */ rank: (m: T) => number }
export function drugSearch<T extends Fields>(meds: readonly T[], query: string): DrugSearch<T> {
  const raw = query.trim().toLowerCase();
  const words = norm(query).split(' ').filter(Boolean);
  if (!raw) return { active: false, fuzzy: false, has: () => true, rank: () => 0 };
  const exact = (m: T) => { const h = hayOf(m); return h.raw.includes(raw) || (words.length > 0 && words.every((t) => hasWord(h, t))); };
  const fuzzy = !meds.some(exact) && words.length > 0;
  const near = (m: T) => { const h = hayOf(m); return words.every((t) => nearWord(h, t)); };
  const rank = (m: T) => {
    const h = hayOf(m);
    return (h.name.startsWith(words[0] ?? raw) ? 4 : 0) + words.reduce((a, t) => a + (h.text.includes(' ' + t + ' ') ? 2 : h.text.includes(' ' + t) ? 1 : 0), 0);
  };
  return { active: true, fuzzy, has: fuzzy ? near : exact, rank };
}
/** The best matches for a picker list, best first. */
export function findDrugs<T extends Fields>(meds: readonly T[], query: string, max: number): T[] {
  const s = drugSearch(meds, query);
  return s.active ? meds.filter(s.has).sort((a, b) => s.rank(b) - s.rank(a) || a.name.localeCompare(b.name, 'th')).slice(0, max) : [];
}
