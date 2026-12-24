import { createHash } from 'node:crypto';
import {
  VEDABASE_CHAPTERS,
  VEDABASE_SB_SUPPLEMENTARY,
  VEDABASE_SMALL_BOOKS,
} from './daily-verse.index';

export const SCRIPTURES = ['bg', 'sb', 'cc', 'iso', 'noi'] as const;
export type Scripture = (typeof SCRIPTURES)[number];
type Reading = Readonly<{ scripture: Scripture; path: string; reference: string }>;

const bookTitles: Record<Scripture, string> = {
  bg: 'Bhagavad-gita',
  sb: 'Srimad-Bhagavatam',
  cc: 'Caitanya-caritamrta',
  iso: 'Sri Isopanisad',
  noi: 'Nectar of Instruction',
};

function referenceFor(path: string): string {
  const [book, ...parts] = path.split('/');
  const title = bookTitles[book as Scripture];
  if (book === 'cc') {
    const [lila, chapter, verse] = parts;
    return title + ' ' + lila[0].toUpperCase() + lila.slice(1) + ' ' + chapter + '.' + verse;
  }
  if (book === 'iso') {
    return title + (parts[0] === 'invocation' ? ' Invocation' : ' Mantra ' + parts[0]);
  }
  if (book === 'noi') return title + ' Text ' + parts[0];
  return title + ' ' + parts.join('.');
}

/**
 * Expand only the numbered metadata from Vedabase. Combined translations occupy
 * one canonical page, so they must appear once, not as separate guessed URLs.
 * Neither the index nor this API holds a copied or generated translation.
 */
function buildCatalogue(): Reading[] {
  const readings: Reading[] = [];
  const paths = new Set<string>();
  function add(path: string, reference = referenceFor(path)) {
    const scripture = path.split('/')[0] as Scripture;
    if (!SCRIPTURES.includes(scripture) || paths.has(path)) {
      throw new Error('Invalid or duplicate verse path: ' + path);
    }
    // Later SB translations are by Srila Prabhupada's disciples. The daily
    // rotation is explicitly restricted to his own translated portion.
    if (scripture === 'sb') {
      const [, canto, chapter] = path.split('/');
      if (+canto > 10 || (+canto === 10 && +chapter > 13)) {
        throw new Error('Outside the Prabhupada-translated Bhagavatam: ' + path);
      }
    }
    paths.add(path);
    readings.push({ scripture, path, reference });
  }

  for (const [chapter, last, combined] of VEDABASE_CHAPTERS) {
    const ranges = new Map<number, number>();
    for (const range of combined.split(' ').filter(Boolean)) {
      const [start, end] = range.split('-').map(Number);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end <= start || end > last || ranges.has(start)) {
        throw new Error('Invalid combined verse metadata: ' + chapter + '/' + range);
      }
      ranges.set(start, end);
    }
    for (let n = 1; n <= last;) {
      const end = ranges.get(n) ?? n;
      add(chapter + '/' + (end === n ? n : n + '-' + end));
      ranges.delete(n);
      n = end + 1;
    }
    if (ranges.size !== 0) throw new Error('Overlapping combined verse ranges: ' + chapter);
  }
  for (const [path, reference] of VEDABASE_SB_SUPPLEMENTARY) add(path, reference);
  for (const path of VEDABASE_SMALL_BOOKS) add(path);
  return readings;
}

export const DAILY_VERSE_CATALOG = buildCatalogue();

// Fixed per-scripture ordering. One reading from each scripture every five
// civil days; no repeat within that scripture until its complete cycle ends.
// Hash sorting avoids years of reading only the earliest chapters and is
// deterministic across restarts. Shorter books naturally complete sooner.
const perScripture = Object.fromEntries(SCRIPTURES.map(scripture => [
  scripture,
  DAILY_VERSE_CATALOG.filter(verse => verse.scripture === scripture)
    .map(verse => ({ verse, order: createHash('sha256').update('bhakti-steps-verse-v2/' + verse.path).digest('hex') }))
    .sort((a, b) => a.order.localeCompare(b.order) || a.verse.path.localeCompare(b.verse.path))
    .map(item => item.verse),
])) as Record<Scripture, Reading[]>;

const epoch = Date.UTC(2026, 11, 24);
const dayMs = 86_400_000;
const mod = (n: number, divisor: number) => ((n % divisor) + divisor) % divisor;

export function dailyVerseForDate(day?: unknown, now = new Date()) {
  const key = day === undefined ? now.toISOString().slice(0, 10) : day;
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    throw new RangeError('Use a valid YYYY-MM-DD date');
  }
  const timestamp = Date.parse(key + 'T00:00:00.000Z');
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== key) {
    throw new RangeError('Use a valid YYYY-MM-DD date');
  }
  const days = (timestamp - epoch) / dayMs;
  const scripture = SCRIPTURES[mod(days, SCRIPTURES.length)];
  const list = perScripture[scripture];
  const cycleIndex = mod(Math.floor(days / SCRIPTURES.length), list.length);
  const verse = list[cycleIndex];
  return {
    day: key,
    scripture: verse.scripture,
    reference: verse.reference,
    source: 'Vedabase',
    translationAuthor: 'Srila Prabhupada',
    translationUrl: 'https://vedabase.io/en/library/' + verse.path + '/',
  };
}
