# Book Marathon rollout

The mobile-friendly browser portal is served at `/book-marathon` and uses existing Bhakti Steps email OTP login. It is not a public unauthenticated data endpoint.

## Deployment order

1. Back up the production PostgreSQL database. Inspect migration history using `npx prisma migrate status`; existing manually applied changes (e.g. program/group links) must not be reset. Use a staging database with the same schema to apply and test the new additive migration.
2. Apply `prisma/migrations/20261130090000_book_distribution/migration.sql` once, through the normal migration deployment process if history is consistent. If the project uses manual Supabase SQL deployment, execute only this migration transaction and record it with `npx prisma migrate resolve --applied 20261130090000_book_distribution` after success. Never run migrate reset or migrate dev against production.
3. The migration creates three tables, enables RLS without direct client policies, and seeds an active December 1–31, 2026 campaign with four editable-by-addition starter catalogue titles. The Prisma database role must own the tables or have appropriate access despite RLS. Confirm existing account deletion cascade works.
4. Run `npm ci`, `npm run build`, and `npm test -- --runInBand book-distribution.service.spec.ts` before merging. Prisma generation needs DATABASE_URL for the config; use a non-production URL for build-only validation.
5. Deploy backend before admin or native app. Open /book-marathon and verify with a normal account and a facilitator account. The campaign accepts dates starting December 1 UTC. Use a staging/test campaign covering today's date to exercise writes before launch. Repeating the same book/date updates its total rather than incrementing. Set zero to correct an entry.
6. Test authorization: devotees cannot retrieve another user's data or group reports; leaders only report on groups assigned via existing program batches and leadership hierarchy; super admins see the entire campaign. Never grant publicly documented review accounts access to live groups.
7. Verify group attribution, date validation, reload, CSV totals, correction, and migration/old feature smoke tests. Share the web portal link once production passes. Native app changes require store submission and approval.

## Scope

Campaign creation, book catalogue additions, daily totals, private personal history, optional single group attribution per book/date, leader/admin reports and CSV. Counts are raw physical copies (no points). Dates use UTC. A person belonging to multiple groups chooses one group per daily title total, avoiding duplicate counting. Changing a daily record replaces its group attribution. No financial/stock tracking, public leaderboard, photos, targets or automated reminders in this first release. The existing OTP infrastructure is reused unchanged; assess its rate limits and demo account isolation before broad public sharing.
