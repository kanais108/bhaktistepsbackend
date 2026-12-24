# Daily verse — backend-owned selection

The additive public read-only endpoint `GET /daily-verse?day=YYYY-MM-DD` returns
the local civil day's selected Bhagavad-gita reference, Sanskrit transliteration,
and canonical Vedabase translation URL. The optional day defaults to UTC today.
The existing 16-verse rotation starts on 2026-01-01; it is now determined on the
server. No database migration or new third-party service is required.

The mobile app opens the unmodified Vedabase page in-app or in the user's browser.
Neither this API nor the app includes AI summaries, alternate translations,
scraped page text or duplicate translation/purport content. The sharing action
copies the verse and its source link, not an unofficial interpretation.

To correct a verse or change the rotation, review the Sanskrit/reference against
the source and update `src/public/daily-verse.catalog.ts`, then deploy the backend.
No store release is necessary for these corrections in v1.4.0 onward. The API
does not cache responses. Do not add English summaries to the response.

If BBT-authorized translation excerpts are later supplied for direct display,
review permissions and use the exact approved text and attribution; do not
generate substitute text. See https://www.bbt.org/permissions.

Run `npm run build` and `npm test -- --runInBand daily-verse.catalog.spec.ts`
before deploying. Existing v1.3.0 apps have a hardcoded daily verse and are not
affected by this endpoint. The mobile branch needs the endpoint deployed first.
