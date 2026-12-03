import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { BookDistributionService } from './book-distribution.service';

const userId = '11111111-1111-4111-8111-111111111111';
const campaignId = '22222222-2222-4222-8222-222222222222';
const bookId = '33333333-3333-4333-8333-333333333333';
const groupId = '44444444-4444-4444-8444-444444444444';

describe('BookDistributionService', () => {
  let db: any;
  let scope: any;
  let service: BookDistributionService;
  beforeEach(() => {
    db = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: userId, isActive: true, role: UserRole.DEVOTEE }) },
      bookCampaign: { findUnique: jest.fn().mockResolvedValue({ id: campaignId, isActive: true, startDate: new Date('2020-01-01'), endDate: new Date('2099-12-31') }), create: jest.fn() },
      bookCatalogue: { findFirst: jest.fn().mockResolvedValue({ id: bookId }) },
      group: { findMany: jest.fn().mockResolvedValue([{ id: groupId, name: 'Group' }]) },
      bookDistributionEntry: { upsert: jest.fn().mockResolvedValue({ quantity: 5 }), findMany: jest.fn().mockResolvedValue([{ userId, quantity: 5 }]) },
    };
    scope = { getAccessibleUserIds: jest.fn().mockResolvedValue([userId]) };
    service = new BookDistributionService(db, scope);
  });

  const entry = { bookId, groupId, entryDate: '2020-01-02', quantity: 5 };
  it('uses the authenticated user and a stable daily key for repeat saves', async () => {
    await service.save(userId, campaignId, { ...entry, userId: 'ignored' });
    await service.save(userId, campaignId, { ...entry, quantity: 8 });
    expect(db.bookDistributionEntry.upsert.mock.calls[0][0].where).toEqual(db.bookDistributionEntry.upsert.mock.calls[1][0].where);
    expect(db.bookDistributionEntry.upsert.mock.calls[1][0].update.quantity).toBe(8);
    expect(db.bookDistributionEntry.upsert.mock.calls[0][0].create.userId).toBe(userId);
  });
  it('rejects invalid dates and quantities', async () => {
    await expect(service.save(userId, campaignId, { ...entry, entryDate: '2020-02-31' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.save(userId, campaignId, { ...entry, quantity: -1 })).rejects.toBeInstanceOf(BadRequestException);
    expect(db.bookDistributionEntry.upsert).not.toHaveBeenCalled();
  });
  it('rejects a group not assigned to the caller', async () => {
    db.group.findMany.mockResolvedValue([]);
    await expect(service.save(userId, campaignId, entry)).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('rejects a devotee attempting to report or create campaigns', async () => {
    await expect(service.report(userId, campaignId, groupId)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.createCampaign(userId, {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.bookDistributionEntry.findMany).not.toHaveBeenCalled();
  });
  it('allows a leader to report only on an assigned group', async () => {
    db.user.findUnique.mockResolvedValue({ id: userId, isActive: true, role: UserRole.SERVANT_LEADER });
    await expect(service.report(userId, campaignId, undefined)).rejects.toBeInstanceOf(ForbiddenException);
    const r = await service.report(userId, campaignId, groupId);
    expect(r.totalBooks).toBe(5);
    expect(db.bookDistributionEntry.findMany.mock.calls[0][0].where.groupId).toBe(groupId);
  });
  it('allows Circle Leaders congregation-wide reports without campaign administration', async () => {
    db.user.findUnique.mockResolvedValue({ id: userId, isActive: true, role: UserRole.CIRCLE_LEADER });
    const report = await service.report(userId, campaignId, undefined);
    expect(report.totalBooks).toBe(5);
    expect(db.bookDistributionEntry.findMany.mock.calls[0][0].where.groupId).toBeUndefined();
    await expect(service.createCampaign(userId, {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.addBook(userId, campaignId, {title: 'Book'})).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('checks the current database role rather than trusting token role', async () => {
    db.user.findUnique.mockResolvedValue({ id: userId, isActive: false, role: UserRole.SUPER_ADMIN });
    await expect(service.campaigns(userId)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
