# Leadership Centre — Phase 1

GET /sadhana/leadership/overview?day=YYYY-MM-DD&days=7 (or 30).

JWT required. Current database role and active status are checked, and the existing devotional member-report scope is reused. Active DEVOTEE accounts only; Circle Leader/Super Admin retain existing global read access. No user-supplied facilitator or member ID. No schema change. Only selected numerical fields and scoped directory contact details are returned. No notes, sleep times or account tokens are read by this endpoint.

Period is inclusive and ends on the supplied device civil date. Today's count means a submitted record, not spiritual achievement. Denominator for period submission coverage is current active members × period days (not historical membership). Reading includes manual Sadhana minutes plus library logs, including days without Sadhana. Hearing null means not recorded; averages of chanting use recorded entries only. No ranking. No writes, notifications or private-data exports are added.

Run npm run build and npm test -- --runInBand leadership-overview.spec.ts.
Device testing: sign in as each leadership role and a devotee, compare with existing reports, verify scoped roster, check weekly/monthly range, empty data, reading-only days, retry and logout. Never merge mobile or publish a store update before acceptance.
