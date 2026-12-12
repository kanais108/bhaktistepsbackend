# Bhakti Steps 1.2.0 — backend local test

No production migration is required for local testing. Never point these commands at the Railway or Supabase production database.

Prerequisites: Docker Desktop, Node 22, a clean checkout of this feature branch.

```bash
docker compose -f compose.devotional.yml up -d --wait
export DATABASE_URL='postgresql://bhakti_local:local_devotional_only@127.0.0.1:54329/bhaktisteps_devotional'
export JWT_SECRET="$(openssl rand -hex 32)"
export RESEND_API_KEY='re_local_only_not_used'
export APPLE_REVIEW_EMAILS='devotee@local.invalid,facilitator@local.invalid,circle@local.invalid'
export APPLE_REVIEW_OTP="$(printf '%06d' $(( RANDOM * RANDOM % 1000000 )))"
echo "Local test OTP: $APPLE_REVIEW_OTP"
export PORT=3000
npm ci
npx prisma migrate deploy
docker compose -f compose.devotional.yml exec -T db psql -v ON_ERROR_STOP=1 -U bhakti_local -d bhaktisteps_devotional < scripts/local-devotional-seed.sql
npm run start:dev
```

The seed creates three isolated accounts; log in with the printed local OTP. This reuses the existing review-account mechanism ONLY with local accounts in this isolated database. Do not use or deploy these environment settings in production. If your shell is not bash/zsh, run bash first. Use the matching mobile branch and 127.0.0.1:3000 for iOS Simulator, 10.0.2.2:3000 for Android emulator. No real email or push is needed. Never copy real congregation data to this test environment.

The repository lacks the historic program-batch/group migration; the local seed repairs that gap only in the named local database. Production migration reconciliation must be reviewed separately before any release. Book and Sadhana tables use the new additive migration, not a reset.

Stop the local database with docker compose -f compose.devotional.yml stop (retains your test data).

Check the regression scenarios in the mobile repository and run npm run build plus the targeted tests in .github/workflows/book-marathon-check.yml.
