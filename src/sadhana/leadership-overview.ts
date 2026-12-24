import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { devotionalMemberIds } from '../authz/devotional-member-scope';
import { dateKey } from '../library/library.service';

const DAY = 86400000;
const dayString = (date: Date) => date.toISOString().slice(0, 10);
const leadershipRoles: UserRole[] = [
  UserRole.SUPER_ADMIN, UserRole.CIRCLE_LEADER,
  UserRole.SECTOR_LEADER, UserRole.SERVANT_LEADER,
];

type Totals = {
  submitted: number;
  rounds: number;
  readingMinutes: number;
  hearingMinutes: number | null;
};
const emptyTotals = (): Totals => ({
  submitted: 0, rounds: 0, readingMinutes: 0, hearingMinutes: null,
});

/**
 * Read-only, bounded 7/30 civil-day view of active DEVOTEE members.
 * The caller is derived from JWT, and current database roles/assignments
 * are rechecked on every request. Never retrieve notes, sleep times,
 * tokens or other private fields for aggregate analytics.
 */
export async function leadershipOverview(
  db: PrismaService, actorId: string, day: unknown, days: unknown,
) {
  const actor = await db.user.findUnique({
    where: { id: actorId }, select: { id: true, role: true, isActive: true },
  });
  if (!actor?.isActive || !leadershipRoles.includes(actor.role)) {
    throw new ForbiddenException('Active leadership account required');
  }
  if (days !== '7' && days !== '30') {
    throw new BadRequestException('Choose 7 or 30 days');
  }
  const end = dateKey(day);
  // A local civil date can be a day ahead of UTC.
  if (end.getTime() > Date.now() + DAY || end.getUTCFullYear() < 2020) {
    throw new BadRequestException('Invalid overview date');
  }
  const count = Number(days);
  const start = new Date(end.getTime() - (count - 1) * DAY);
  const keys = Array.from({ length: count }, (_, i) =>
    dayString(new Date(start.getTime() + i * DAY)));
  const endKey = dayString(end);

  // Use the same member-report scope as existing Sadhana history.
  // Admin and Circle Leader have the established global read scope.
  const allowed = await devotionalMemberIds(db, actor);
  const users = await db.user.findMany({
    where: {
      isActive: true, role: UserRole.DEVOTEE,
      ...(allowed === null ? {} : { id: { in: allowed } }),
    },
    select: { id: true, fullName: true, email: true, phone: true, role: true },
    orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
  });
  const ids = users.map(user => user.id);
  const where = { userId: { in: ids }, entryDate: { gte: start, lte: end } };
  const daily = new Map(keys.map(key => [key, emptyTotals()]));
  const byMember = new Map(ids.map(id => [id, {
    ...emptyTotals(), submittedToday: false, lastRecordedDay: null as string | null,
  }]));
  if (ids.length) {
    const [entries, reading] = await Promise.all([
      db.sadhana.findMany({
        where,
        select: {
          userId: true, entryDate: true, japaRounds: true, readingMinutes: true,
          hearingPrabhupadaMinutes: true, hearingGuruMinutes: true, hearingOtherMinutes: true,
        },
      }),
      db.libraryReading.groupBy({
        by: ['userId', 'entryDate'], where, _sum: { minutes: true },
      }),
    ]);
    for (const entry of entries) {
      const key = dayString(entry.entryDate);
      const member = byMember.get(entry.userId), date = daily.get(key);
      if (!member || !date) continue;
      const parts = [entry.hearingPrabhupadaMinutes, entry.hearingGuruMinutes, entry.hearingOtherMinutes]
        .filter((value): value is number => value !== null);
      for (const target of [member, date]) {
        target.submitted++;
        target.rounds += entry.japaRounds;
        target.readingMinutes += entry.readingMinutes;
        if (parts.length) {
          target.hearingMinutes = (target.hearingMinutes ?? 0) + parts.reduce((a, b) => a + b, 0);
        }
      }
      member.submittedToday ||= key === endKey;
      if (!member.lastRecordedDay || key > member.lastRecordedDay) member.lastRecordedDay = key;
    }
    // Library-only reading days count as reading, not Sadhana submissions.
    for (const log of reading) {
      const member = byMember.get(log.userId), date = daily.get(dayString(log.entryDate));
      if (!member || !date) continue;
      const minutes = log._sum.minutes ?? 0;
      member.readingMinutes += minutes;
      date.readingMinutes += minutes;
    }
  }
  const timeline = keys.map(day => ({ day, ...daily.get(day)! }));
  const totals = emptyTotals();
  for (const date of timeline) {
    totals.submitted += date.submitted;
    totals.rounds += date.rounds;
    totals.readingMinutes += date.readingMinutes;
    if (date.hearingMinutes !== null) totals.hearingMinutes = (totals.hearingMinutes ?? 0) + date.hearingMinutes;
  }
  return {
    fromDay: keys[0], toDay: endKey, days: count, memberCount: users.length,
    submittedToday: daily.get(endKey)!.submitted,
    totals, timeline,
    members: users.map(user => ({ ...user, ...byMember.get(user.id)! })),
  };
}
