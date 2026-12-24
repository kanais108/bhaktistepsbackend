# Daily Verse — verified Vedabase catalogue

The additive public read-only endpoint `GET /daily-verse?day=YYYY-MM-DD` returns
a civil date, scripture key, verse reference, canonical official Vedabase URL,
source and translation author. The optional date defaults to UTC today.

The index was checked on 2026-12-24 against the English Vedabase chapter
listings. It stores ONLY chapter/verse numbers, grouped-page ranges, and
canonical slugs. Exact text (including Sanskrit/Bengali, word-for-word meanings,
translation and purport) is read from the original Vedabase page, not copied,
generated or served by this API.

| Scripture | Scope | Official reading pages |
| --- | --- | ---: |
| Bhagavad-gita | 18 chapters, all 700 numbered verses | 657 |
| Srimad-Bhagavatam | Cantos 1–9, Canto 10 chapters 1–13 through 10.13.64 | 8,261 |
| Caitanya-caritamrta | Adi (17), Madhya (25), Antya (20) chapters | 10,604 |
| Sri Isopanisad | Invocation and all 18 mantras | 19 |
| Nectar of Instruction | All 11 texts | 11 |
| Total | Combined translations count once | 19,552 |

The SB selection intentionally excludes 10.14 onward and Cantos 11–12:
those translations were completed by Srila Prabhupada's disciples. See
https://yoga.krishna.com/en/pdf/e-books/Srimad-Bhagavatam_Canto_10.pdf
(end of Canto 10 Part Three) and https://vedabase.io/en/library/sb/10/13/64/.
The existing Spiritual Library can still link to the complete Bhagavatam.
The SB 4.29 supplementary canonical pages were individually verified.

A fixed, deterministic five-day rotation alternates scriptures; it exhausts
each scripture's own full catalogue before repeating a page from that book.
This keeps small works regularly represented instead of hiding them for years.
The cycle begins 2026-12-24. A date returns the same page across deployments
unless maintainers intentionally change the index/algorithm.

For catalogue updates, review canonical numbers at
https://vedabase.io/en/library/bg/, /sb/, /cc/, /iso/ and /noi/ and update
`src/public/daily-verse.index.ts` in a backend commit. No database migration
or mobile release is needed for corrections within these five supported works.
Use grouped URLs as published (not separate guessed references).
Never add AI summaries or alternate translations. For reuse of copyrighted
text separately from the official page, consult https://www.bbt.org/permissions.

Run `npm run build` and `npm test -- --runInBand daily-verse.catalog.spec.ts`.
The v1.4.0 mobile branch requires the new endpoint contract; keep production
unchanged until approved. Existing v1.3.0 apps still use their hardcoded card.
