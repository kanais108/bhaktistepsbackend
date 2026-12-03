import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AccessScopeService } from '../authz/access-scope.service';

type Input = Record<string, unknown>;
const groupSelect = { id: true, name: true } as const;
const entryInclude = { book: { select: { id: true, title: true, language: true } }, group: { select: groupSelect } } as const;

@Injectable()
export class BookDistributionService {
  constructor(private readonly db: PrismaService, private readonly scope: AccessScopeService) {}

  private async actor(userId: string) {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user?.isActive) throw new ForbiddenException('Active account required');
    return user;
  }
  private uuid(value: unknown, label: string): string {
    if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new BadRequestException(label + ' is invalid');
    return value;
  }
  private text(value: unknown, label: string, max: number): string {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new BadRequestException(label + ' is required (max ' + max + ' characters)');
    return value.trim();
  }
  private date(value: unknown): Date {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Use YYYY-MM-DD');
    const date = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) throw new BadRequestException('Invalid date');
    return date;
  }
  private async campaign(id: string) {
    const campaign = await this.db.bookCampaign.findUnique({ where: { id: this.uuid(id, 'Campaign') } });
    if (!campaign) throw new NotFoundException('Campaign not found');
    return campaign;
  }
  private async admin(userId: string) {
    if ((await this.actor(userId)).role !== UserRole.SUPER_ADMIN) throw new ForbiddenException('Super admin required');
  }
  async campaigns(userId: string) {
    const user = await this.actor(userId);
    return this.db.bookCampaign.findMany({ where: (user.role === UserRole.SUPER_ADMIN || user.role === UserRole.CIRCLE_LEADER) ? {} : { isActive: true }, orderBy: { startDate: 'desc' } });
  }
  async createCampaign(userId: string, body: Input) {
    await this.admin(userId);
    const name = this.text(body.name, 'Name', 200);
    const startDate = this.date(body.startDate), endDate = this.date(body.endDate);
    if (endDate < startDate) throw new BadRequestException('End date must not precede start date');
    return this.db.bookCampaign.create({ data: { name, startDate, endDate } });
  }
  async addBook(userId: string, id: string, body: Input) {
    await this.admin(userId);
    await this.campaign(id);
    const title = this.text(body.title, 'Title', 200), language = this.text(body.language ?? 'English', 'Language', 80);
    return this.db.bookCatalogue.upsert({ where: { campaignId_title_language: { campaignId: id, title, language } }, update: { isActive: true }, create: { campaignId: id, title, language } });
  }
  private async groupAccess(userId: string, role: UserRole) {
    const ownGroups = await this.db.group.findMany({ where: { isActive: true, OR: [
      { members: { some: { userId } } },
      { programBatches: { some: { isActive: true, leaderId: userId } } }
    ] }, select: groupSelect, orderBy: { name: 'asc' } });
    if (role === UserRole.SUPER_ADMIN || role === UserRole.CIRCLE_LEADER) return { ownGroups, reportGroups: await this.db.group.findMany({ select: groupSelect, orderBy: { name: 'asc' } }), canReportAll: true };
    if (role === UserRole.DEVOTEE) return { ownGroups, reportGroups: [], canReportAll: false };
    const leaderIds = await this.scope.getAccessibleUserIds(userId) ?? [userId];
    const reportGroups = await this.db.group.findMany({ where: { programBatches: { some: { leaderId: { in: leaderIds } } } }, select: groupSelect, orderBy: { name: 'asc' } });
    return { ownGroups, reportGroups, canReportAll: false };
  }
  async overview(userId: string, id: string) {
    const user = await this.actor(userId), campaign = await this.campaign(id);
    if (!campaign.isActive && user.role !== UserRole.SUPER_ADMIN && user.role !== UserRole.CIRCLE_LEADER) throw new NotFoundException('Campaign not available');
    const [books, entries, access] = await Promise.all([
      this.db.bookCatalogue.findMany({ where: { campaignId: id, isActive: true }, orderBy: [{ title: 'asc' }, { language: 'asc' }] }),
      this.db.bookDistributionEntry.findMany({ where: { campaignId: id, userId }, include: entryInclude, orderBy: { entryDate: 'desc' } }),
      this.groupAccess(userId, user.role),
    ]);
    return { campaign, books, entries, totalBooks: entries.reduce((n, e) => n + e.quantity, 0), ...access, canManageCampaigns: user.role === UserRole.SUPER_ADMIN };
  }
  async save(userId: string, id: string, body: Input) {
    const user = await this.actor(userId), campaign = await this.campaign(id);
    const entryDate = this.date(body.entryDate), today = this.date(new Date().toISOString().slice(0,10));
    if (!campaign.isActive || entryDate < campaign.startDate || entryDate > campaign.endDate || entryDate > today) throw new BadRequestException('Date must be within the active campaign and not in the future (UTC)');
    const bookId = this.uuid(body.bookId, 'Book');
    if (!await this.db.bookCatalogue.findFirst({ where: { id: bookId, campaignId: id, isActive: true } })) throw new BadRequestException('Book is not available in this campaign');
    const quantity = body.quantity;
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 0 || quantity > 100000) throw new BadRequestException('Quantity must be a whole number from 0 to 100000');
    const groupId = body.groupId == null || body.groupId === '' ? null : this.uuid(body.groupId, 'Group');
    const { ownGroups } = await this.groupAccess(userId, user.role);
    if (groupId && !ownGroups.some(g => g.id === groupId)) throw new ForbiddenException('Group is not assigned to you');
    const notes = body.notes == null || body.notes === '' ? null : this.text(body.notes, 'Notes', 500);
    return this.db.bookDistributionEntry.upsert({
      where: { campaignId_userId_bookId_entryDate: { campaignId: id, userId, bookId, entryDate } },
      update: { quantity, groupId, notes }, create: { campaignId: id, userId, bookId, entryDate, quantity, groupId, notes }, include: entryInclude,
    });
  }
  async report(userId: string, id: string, group: string | undefined, from?: string, to?: string) {
    const user = await this.actor(userId), campaign = await this.campaign(id);
    const { reportGroups, canReportAll } = await this.groupAccess(userId, user.role);
    if (!canReportAll && (!group || !reportGroups.some(g => g.id === group))) throw new ForbiddenException('Select an assigned group');
    if (group) this.uuid(group, 'Group');
    if (!campaign.isActive && !canReportAll) throw new NotFoundException('Campaign not available');
    const start = from ? this.date(from) : campaign.startDate, end = to ? this.date(to) : campaign.endDate;
    if (start > end || start < campaign.startDate || end > campaign.endDate) throw new BadRequestException('Select dates within the campaign');
    const where: Prisma.BookDistributionEntryWhereInput = { campaignId: id, entryDate: { gte: start, lte: end }, quantity: { gt: 0 }, ...(group ? { groupId: group } : {}) };
    const entries = await this.db.bookDistributionEntry.findMany({ where, select: { id: true, userId: true, entryDate: true, quantity: true, ...entryInclude, user: { select: { id: true, fullName: true } } }, orderBy: [{ entryDate: 'asc' }, { id: 'asc' }], take: 10001 });
    if (entries.length > 10000) throw new BadRequestException('Report exceeds 10000 rows. Select a shorter date range.');
    return { entries, totalBooks: entries.reduce((n,e) => n + e.quantity, 0), participants: new Set(entries.map(e => e.userId)).size };
  }
}
