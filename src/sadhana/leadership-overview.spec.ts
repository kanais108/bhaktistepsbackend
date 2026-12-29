import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { leadershipOverview } from './leadership-overview';
import { SadhanaController } from './sadhana.controller';

describe('Leadership overview: read scope and accurate metrics', () => {
  const day = '2026-12-24';
  const date = new Date(day + 'T00:00:00Z');
  const previous = new Date('2026-12-23T00:00:00Z');
  const member = { id: 'member', fullName: 'Assigned devotee', email: 'test@example.com', phone: null, role: UserRole.DEVOTEE };
  function mock(role: UserRole = UserRole.SERVANT_LEADER, active = true) {
    const db: any = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'actor', role, isActive: active }),
        findMany: jest.fn().mockImplementation(async (query) => {
          if (query.select.fullName) return [member];
          if (query.where.role === UserRole.SERVANT_LEADER) return [{ id: 'child' }];
          return [{ id: 'member' }];
        }),
      },
      programMember: { findMany: jest.fn().mockResolvedValue([{ userId: 'roster' }]) },
      sadhana: { findMany: jest.fn().mockResolvedValue([
        { userId: 'member', entryDate: date, japaRounds: 16, readingMinutes: 10, hearingPrabhupadaMinutes: 5, hearingGuruMinutes: null, hearingOtherMinutes: 0 },
        { userId: 'member', entryDate: previous, japaRounds: 8, readingMinutes: 0, hearingPrabhupadaMinutes: null, hearingGuruMinutes: null, hearingOtherMinutes: null },
      ]) },
      libraryReading: { groupBy: jest.fn().mockResolvedValue([
        { userId: 'member', entryDate: date, _sum: { minutes: 20 } },
        { userId: 'member', entryDate: new Date('2026-12-22T00:00:00Z'), _sum: { minutes: 7 } },
      ]) },
    };
    return db;
  }
  it.each([UserRole.DEVOTEE, UserRole.SERVANT_LEADER])('rejects nonleader/inactive actor %s before member queries', async role => {
    const db = mock(role, role === UserRole.DEVOTEE);
    await expect(leadershipOverview(db, 'actor', day, '7')).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.user.findMany).not.toHaveBeenCalled();
    expect(db.sadhana.findMany).not.toHaveBeenCalled();
  });
  it('restricts servant leader to active devotees in direct and roster scope', async () => {
    const db = mock();
    const data = await leadershipOverview(db, 'actor', day, '7');
    expect(db.user.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { isActive: true, role: UserRole.DEVOTEE, id: { in: ['actor', 'member', 'roster'] } },
    }));
    expect(db.sadhana.findMany.mock.calls[0][0].where.userId).toEqual({ in: ['member'] });
    expect(db.sadhana.findMany.mock.calls[0][0].select.notes).toBeUndefined();
    expect(data.members.map(m => m.id)).toEqual(['member']);
    expect(data.memberCount).toBe(1);
    expect(data.submittedToday).toBe(1);
    expect(data.totals).toEqual({ submitted: 2, rounds: 24, readingMinutes: 37, hearingMinutes: 5 });
    expect(data.timeline).toHaveLength(7);
    expect(data.timeline.find(d => d.day === '2026-12-22')).toEqual({
      day: '2026-12-22', submitted: 0, rounds: 0, readingMinutes: 7, hearingMinutes: null,
    });
    expect(data.timeline.find(d => d.day === '2026-12-23')?.hearingMinutes).toBeNull();
    expect(data.members[0].lastRecordedDay).toBe(day);
  });
  it('includes subordinate servant leader rosters for sector leaders', async () => {
    const db = mock(UserRole.SECTOR_LEADER);
    await leadershipOverview(db, 'actor', day, '30');
    expect(db.programMember.findMany.mock.calls[0][0].where.batch.leaderId.in).toEqual(['actor', 'child']);
  });
  it.each([UserRole.CIRCLE_LEADER, UserRole.SUPER_ADMIN])('preserves existing global read scope %s', async role => {
    const db = mock(role);
    await leadershipOverview(db, 'actor', day, '30');
    expect(db.user.findMany.mock.calls[0][0].where).toEqual({ isActive: true, role: UserRole.DEVOTEE });
  });
  it('returns honest empty data and avoids querying histories without members', async () => {
    const db = mock(UserRole.SUPER_ADMIN);
    db.user.findMany.mockResolvedValueOnce([]);
    const data = await leadershipOverview(db, 'actor', day, '30');
    expect(data.memberCount).toBe(0);
    expect(data.totals.hearingMinutes).toBeNull();
    expect(data.timeline).toHaveLength(30);
    expect(db.sadhana.findMany).not.toHaveBeenCalled();
  });
  it.each([['2026-02-30', '7'], [day, '31'], [day, ['7']], ['not a date', '7']])('rejects invalid date/range %s %s', async (d, days) => {
    const db = mock();
    await expect(leadershipOverview(db, 'actor', d, days)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
  it('controller derives actor from the authenticated request, not a supplied leader id', async () => {
    const service: any = { getLeadershipOverview: jest.fn() };
    await new SadhanaController(service).getLeadershipOverview({ user: { userId: 'actor' } }, day, '7');
    expect(service.getLeadershipOverview).toHaveBeenCalledWith('actor', day, '7');
  });
});
