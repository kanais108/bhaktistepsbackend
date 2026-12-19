import {
  ForbiddenException,
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateEventSeriesDto } from './dto/create-event-series.dto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AccessScopeService } from '../authz/access-scope.service';

@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessScopeService: AccessScopeService,
  ) {}

  async create(data: {
    templeId: string;
    groupId?: string | null;
    category: any;
    title: string;
    description?: string | null;
    posterImageUrl?: string | null;
    eventMode?: any;
    locationName?: string | null;
    startsAt: Date;
    endsAt: Date;
    attendanceMode?: any;
    createdByUserId?: string | null;
  }) {
    let treeId: string | null = null;

    if (data.createdByUserId) {
      const creator = await this.prisma.user.findUnique({
        where: { id: data.createdByUserId },
      });

      if (!creator) {
        throw new NotFoundException('Creator user not found');
      }

      treeId = creator.treeId ?? null;
    }

    return this.prisma.event.create({
      data: {
        templeId: data.templeId,
        groupId: data.groupId ?? null,
        category: data.category,
        title: data.title,
        description: data.description ?? null,
        posterImageUrl: data.posterImageUrl ?? null,
        eventMode: data.eventMode ?? 'offline',
        locationName: data.locationName ?? null,
        startsAt: data.startsAt,
        endsAt: data.endsAt,
        attendanceMode: data.attendanceMode ?? 'qr',
        createdByUserId: data.createdByUserId ?? null,
        treeId,
      },
      include: {
        temple: true,
        group: true,
        createdByUser: true,
        tree: true,
      },
    });
  }

  async createSeries(dto: CreateEventSeriesDto, viewerUserId: string) {
    const creator = await this.accessScopeService.getUserOrThrow(viewerUserId);
    if (!creator.isActive || creator.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Active super administrator required');
    }
    const title = dto.title.trim();
    if (!title) throw new BadRequestException('Event title is required');
    const temple = await this.prisma.temple.findFirst({where:{id:dto.templeId,isActive:true}});
    if (!temple) throw new BadRequestException('Active temple required');
    if (dto.groupId) {
      const group = await this.prisma.group.findFirst({where:{id:dto.groupId,templeId:dto.templeId,isActive:true}});
      if (!group) throw new BadRequestException('Group must belong to the selected temple');
    }
    if (!Array.isArray(dto.occurrences) || dto.occurrences.length < 2 || dto.occurrences.length > 52) {
      throw new BadRequestException('Choose between 2 and 52 occurrences');
    }
    const dates = dto.occurrences.map(o=>({startsAt:new Date(o.startsAt),endsAt:new Date(o.endsAt)}));
    dates.sort((a,b)=>a.startsAt.getTime()-b.startsAt.getTime());
    const first = dates[0];
    const maxSpan = 366 * 86400000;
    for (let i=0;i<dates.length;i++) {
      const {startsAt,endsAt}=dates[i];
      if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) ||
          endsAt <= startsAt || startsAt < new Date() ||
          endsAt.getTime()-first.startsAt.getTime()>maxSpan ||
          (i>0 && startsAt<dates[i-1].endsAt)) {
        throw new BadRequestException('Use valid non-overlapping future dates within one year');
      }
    }
    const rows: Prisma.EventCreateManyInput[] = dates.map(d=>({
      templeId:dto.templeId,groupId:dto.groupId??null,category:dto.category,
      title,description:dto.description??null,posterImageUrl:dto.posterImageUrl??null,
      eventMode:dto.eventMode??'offline',locationName:dto.locationName??null,
      attendanceMode:dto.attendanceMode??'qr',createdByUserId:viewerUserId,
      treeId:creator.treeId??null,startsAt:d.startsAt,endsAt:d.endsAt,
    }));
    // Serialize duplicate checks for the same temple/group/title and write as one transaction.
    return this.prisma.$transaction(async tx=>{
      const key = JSON.stringify([dto.templeId,dto.groupId??null,title]);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      const existing=await tx.event.findFirst({where:{
        templeId:dto.templeId,groupId:dto.groupId??null,title,
        startsAt:{in:dates.map(d=>d.startsAt)},
      },select:{id:true}});
      if(existing)throw new BadRequestException('An occurrence already exists; no new events created');
      return tx.event.createMany({data:rows});
    });
  }

  async findAllScoped(viewerUserId: string) {
    const { accessibleUserIds, currentUser } =
      await this.accessScopeService.getReadableScope(viewerUserId);

    const where: Prisma.EventWhereInput = {
      isActive: true,
    };

    if (currentUser.role !== 'SUPER_ADMIN') {
      const memberships = await this.prisma.groupMember.findMany({
        where:{userId:viewerUserId,group:{isActive:true}},
        select:{groupId:true,group:{select:{templeId:true}}},
      });
      const groupIds=memberships.map(m=>m.groupId);
      const templeIds=[...new Set(memberships.map(m=>m.group.templeId))];
      const clauses: Prisma.EventWhereInput[] = [
        {groupId:{in:groupIds}},
        {groupId:null,templeId:{in:templeIds}},
      ];
      // Members can see their assigned group and congregation. Leadership
      // management scope continues to cover the events they manage.
      if(currentUser.role!=='DEVOTEE'){
        if(currentUser.role==='CIRCLE_LEADER'&&currentUser.treeId){
          clauses.push({treeId:currentUser.treeId});
        }else{
          clauses.push({createdByUserId:{in:accessibleUserIds??[viewerUserId]},...(currentUser.treeId?{treeId:currentUser.treeId}:{})});
        }
      }
      where.OR=clauses;
    }

    return this.prisma.event.findMany({
      where,
      orderBy: { startsAt: 'asc' },
      include: {
        temple: true,
        group: true,
        createdByUser: {select:{id:true,fullName:true}},
      },
    });
  }

  async update(
    eventId: string,
    viewerUserId: string,
    data: {
      templeId?: string;
      groupId?: string | null;
      category?: any;
      title?: string;
      description?: string | null;
      posterImageUrl?: string | null;
      eventMode?: any;
      locationName?: string | null;
      startsAt?: Date;
      endsAt?: Date;
      attendanceMode?: any;
      isActive?: boolean;
    },
  ) {
    const { accessibleUserIds, currentUser } =
      await this.accessScopeService.getScopedUserIdsAndTree(viewerUserId);

    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    if (accessibleUserIds !== null) {
      if (
        !event.createdByUserId ||
        !accessibleUserIds.includes(event.createdByUserId)
      ) {
        throw new ForbiddenException(
          'You do not have permission to update this event',
        );
      }

      if (currentUser.treeId && event.treeId !== currentUser.treeId) {
        throw new ForbiddenException(
          'You do not have permission to update this event',
        );
      }
    }

    return this.prisma.event.update({
      where: { id: eventId },
      data: {
        templeId: data.templeId ?? event.templeId,
        groupId: data.groupId !== undefined ? data.groupId : event.groupId,
        category: data.category ?? event.category,
        title: data.title ?? event.title,
        description:
          data.description !== undefined ? data.description : event.description,
        posterImageUrl:
          data.posterImageUrl !== undefined
            ? data.posterImageUrl
            : event.posterImageUrl,
        eventMode: data.eventMode ?? event.eventMode,
        locationName:
          data.locationName !== undefined
            ? data.locationName
            : event.locationName,
        startsAt: data.startsAt ?? event.startsAt,
        endsAt: data.endsAt ?? event.endsAt,
        attendanceMode: data.attendanceMode ?? event.attendanceMode,
        isActive: data.isActive !== undefined ? data.isActive : event.isActive,
      },
      include: {
        temple: true,
        group: true,
        createdByUser: true,
        tree: true,
      },
    });
  }

  async deactivate(eventId: string, viewerUserId: string) {
    return this.update(eventId, viewerUserId, {
      isActive: false,
    });
  }
}
