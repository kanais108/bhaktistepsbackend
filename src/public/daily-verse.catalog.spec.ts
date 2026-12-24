import { DAILY_VERSE_CATALOG, dailyVerseForDate } from './daily-verse.catalog';
import { DailyVerseController } from './daily-verse.controller';
import { BadRequestException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PublicModule } from './public.module';

describe('daily verse catalogue', () => {
  it('rotates all 16 existing references and maps them to the official edition', () => {
    const seen = new Set<string>();
    for (let i = 0; i < DAILY_VERSE_CATALOG.length; i++) {
      const day = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      const verse = dailyVerseForDate(day);
      const source = DAILY_VERSE_CATALOG[i];
      expect(verse.day).toBe(day);
      expect(verse.translationUrl).toBe('https://vedabase.io/en/library/bg/' + source.path + '/');
      expect(verse.sanskrit).toBe(source.sanskrit);
      expect(verse.source).toBe('Vedabase');
      expect(Object.keys(verse).sort()).toEqual(['day', 'reference', 'sanskrit', 'source', 'translationUrl']);
      seen.add(verse.reference);
    }
    expect(seen.size).toBe(16);
    expect(dailyVerseForDate('2026-01-17').reference).toBe(dailyVerseForDate('2026-01-01').reference);
  });
  it('preserves Bhagavad-gita 4.34 and its canonical official source', () => {
    const verse = dailyVerseForDate('2026-01-05');
    expect(verse.reference).toBe('Bhagavad-gita 4.34');
    expect(verse.translationUrl).toBe('https://vedabase.io/en/library/bg/4/34/');
  });
  it('uses the supplied civil date or server UTC today, including pre-epoch and leap dates', () => {
    expect(dailyVerseForDate(undefined, new Date('2026-12-24T01:00:00Z')).day).toBe('2026-12-24');
    expect(dailyVerseForDate('2025-12-31').reference).toBe('Bhagavad-gita 18.66');
    expect(dailyVerseForDate('2028-02-29').day).toBe('2028-02-29');
  });
  it('rejects invalid or ambiguous dates', () => {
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
  afterAll(async () => {
    await app?.close();
  });
  it('returns the exact source URL and no summary, without credentials', async () => {
    const response = await request(app.getHttpServer())
      .get('/daily-verse?day=2026-01-05')
      .expect(200)
      .expect('Cache-Control', 'no-store');
    expect(response.body).toEqual(dailyVerseForDate('2026-01-05'));
  });
  it('returns HTTP 400 for an invalid date', async () => {
    await request(app.getHttpServer()).get('/daily-verse?day=2026-02-30').expect(400);
  });
});
