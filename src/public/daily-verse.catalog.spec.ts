import { DAILY_VERSE_CATALOG, SCRIPTURES, dailyVerseForDate } from './daily-verse.catalog';
import { VEDABASE_CHAPTERS } from './daily-verse.index';
import { DailyVerseController } from './daily-verse.controller';
import { BadRequestException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PublicModule } from './public.module';

const expected = { bg: 657, sb: 8261, cc: 10604, iso: 19, noi: 11 };
const dayAt = (offset: number) => new Date(Date.UTC(2026, 11, 24 + offset)).toISOString().slice(0, 10);

describe('Prabhupada-only daily verse catalogue', () => {
  it('includes every verified text page from the five eligible scriptures', () => {
    expect(VEDABASE_CHAPTERS.length).toBe(294);
    expect(DAILY_VERSE_CATALOG.length).toBe(19552);
    expect(new Set(DAILY_VERSE_CATALOG.map(v => v.path)).size).toBe(19552);
    for (const book of SCRIPTURES) {
      expect(DAILY_VERSE_CATALOG.filter(v => v.scripture === book)).toHaveLength(expected[book]);
    }
    for (const [book, totalTexts] of [['bg', 700], ['sb', 8830], ['cc', 10792]] as const) {
      expect(VEDABASE_CHAPTERS.filter(row => row[0].startsWith(book + '/')).reduce((n, row) => n + row[1], 0)).toBe(totalTexts);
    }
  });
  it('uses exact combined and supplementary URLs and only the Prabhupada-authored SB scope', () => {
    const paths = new Set(DAILY_VERSE_CATALOG.map(v => v.path));
    for (const path of ['bg/1/16-18', 'sb/4/29/1a-2a', 'sb/4/29/1b', 'sb/4/29/2b', 'sb/10/13/64', 'cc/adi/1/1', 'iso/invocation', 'noi/11']) {
      expect(paths.has(path)).toBe(true);
    }
    for (const path of ['bg/1/16', 'bg/1/17', 'bg/1/18', 'sb/10/14/1', 'sb/11/1/1', 'sb/12/1/1']) {
      expect(paths.has(path)).toBe(false);
    }
    for (const v of DAILY_VERSE_CATALOG.filter(v => v.scripture === 'sb')) {
      const [, canto, chapter] = v.path.split('/');
      expect(+canto < 10 || (+canto === 10 && +chapter <= 13)).toBe(true);
    }
  });
  it('rotates across all five on successive days, and does not repeat within each scripture cycle', () => {
    for (const [index, book] of SCRIPTURES.entries()) {
      const selected = new Set<string>();
      const first = dailyVerseForDate(dayAt(index));
      for (let i = 0; i < expected[book]; i++) {
        const day = dayAt(i * SCRIPTURES.length + index);
        const verse = dailyVerseForDate(day);
        expect(verse.day).toBe(day);
        expect(verse.scripture).toBe(book);
        expect(verse.translationAuthor).toBe('Srila Prabhupada');
        expect(verse.source).toBe('Vedabase');
        expect(verse.translationUrl).toMatch(/^https:\/\/vedabase\.io\/en\/library\//);
        expect(Object.keys(verse).sort()).toEqual(['day', 'reference', 'scripture', 'source', 'translationAuthor', 'translationUrl']);
        selected.add(verse.translationUrl);
      }
      expect(selected.size).toBe(expected[book]);
      expect(dailyVerseForDate(dayAt(expected[book] * SCRIPTURES.length + index)).translationUrl).toBe(first.translationUrl);
    }
  }, 30000);
  it('uses the requested civil date, including negative offsets and leap days', () => {
    expect(dailyVerseForDate(undefined, new Date('2026-12-24T01:00:00Z'))).toEqual(dailyVerseForDate('2026-12-24'));
    expect(dailyVerseForDate('2026-12-23').scripture).toBe('noi');
    expect(dailyVerseForDate('2028-02-29').day).toBe('2028-02-29');
    expect(dailyVerseForDate('2026-12-24')).toEqual(dailyVerseForDate('2026-12-24'));
  });
  it('rejects malformed dates', () => {
    for (const invalid of ['', '2026-02-29', '2026-13-01', '2026-1-1', '2026-01-01T00:00:00Z', ['2026-01-01'], null]) {
      expect(() => dailyVerseForDate(invalid)).toThrow(RangeError);
    }
    expect(() => new DailyVerseController().today('2026-02-30')).toThrow(BadRequestException);
  });
});

describe('daily verse public HTTP endpoint', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [PublicModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  it('returns only source metadata, without credentials', async () => {
    const response = await request(app.getHttpServer())
      .get('/daily-verse?day=2026-12-24').expect(200).expect('Cache-Control', 'no-store');
    expect(response.body).toEqual(dailyVerseForDate('2026-12-24'));
  });
  it('returns HTTP 400 for an invalid date', async () => {
    await request(app.getHttpServer()).get('/daily-verse?day=2026-02-30').expect(400);
  });
});
