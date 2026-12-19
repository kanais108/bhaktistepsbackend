import {
  ForbiddenException,
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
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

  private validateTimes(startsAt: Date, endsAt: Date) {
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) {
      throw new BadRequestException('End time must be after a valid start time');
    }
  }

  private async validateTarget(templeId: string, groupId?: string | null) {
    if (!await this.prisma.temple.findFirst({where:{id:templeId,isActive:true},select:{id:true}})) {
      throw new BadRequestException('Active temple required');
    }
    if (groupId && !await this.prisma.group.findFirst({where:{id:groupId,templeId,isActive:true},select:{id:true}})) {
      throw new BadRequestException('Group must belong to the selected temple');
    }
  }

  private async authorizeTarget(userId:string,role:string,templeId:string,groupId?:string|null){
    if(role==='SUPER_ADMIN')return;
    const ids=await this.accessScopeService.getAccessibleUserIds(userId);
    const member=await this.prisma.groupMember.findFirst({where:{userId:{in:ids??[userId]},group:{templeId,isActive:true},...(groupId?{groupId}:{})},select:{id:true}});
    if(!member)throw new ForbiddenException('The selected congregation or group is outside your management scope');
  }

  private meetingLink(value: string | null | undefined): string | null {
    if (!value) return null;
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
      return url.toString();
    } catch {
      throw new BadRequestException('Use a valid HTTPS meeting link');
    }
  }

  async create(data: {
    templeId: string;
    groupId?: string | null;
    category: any;
    title: string;
    description?: string | null;
    posterImageUrl?: string | null;
    featured?: boolean;
    meetingUrl?: string | null;
    eventMode?: any;
    locationName?: string | null;
    startsAt: Date;
    endsAt: Date;
    attendanceMode?: any;
    createdByUserId?: string | null;
  }) {
    this.validateTimes(data.startsAt,data.endsAt);
    await this.validateTarget(data.templeId,data.groupId);
    if (!data.title.trim()) throw new BadRequestException('Title is required');
    let treeId: string | null = null;

    if (data.createdByUserId) {
      const creator = await this.prisma.user.findUnique({
        where: { id: data.createdByUserId },
      });

      if (!creator) {
        throw new NotFoundException('Creator user not found');
      }

      if (!creator.isActive || creator.role==='DEVOTEE') throw new ForbiddenException('Active leader required');
      await this.authorizeTarget(creator.id,creator.role,data.templeId,data.groupId);
      treeId = creator.treeId ?? null;
    }

    return this.prisma.event.create({
      data: {
        templeId: data.templeId,
        groupId: data.groupId ?? null,
        category: data.category,
        title: data.title.trim(),
        description: data.description ?? null,
        posterImageUrl: data.posterImageUrl ?? null,
        featured: data.featured === true,
        meetingUrl: this.meetingLink(data.meetingUrl),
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
        createdByUser: {select:{id:true,fullName:true}},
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
    const seriesId=randomUUID();
    const meetingUrl=this.meetingLink(dto.meetingUrl);
    const rows: Prisma.EventCreateManyInput[] = dates.map(d=>({
      templeId:dto.templeId,groupId:dto.groupId??null,category:dto.category,
      title,description:dto.description??null,posterImageUrl:dto.posterImageUrl??null,
      eventMode:dto.eventMode??'offline',locationName:dto.locationName??null,
      attendanceMode:dto.attendanceMode??'qr',createdByUserId:viewerUserId,
      treeId:creator.treeId??null,startsAt:d.startsAt,endsAt:d.endsAt,
      seriesId,featured:dto.featured===true,meetingUrl,
    }));
    // Serialize duplicate checks for the same temple/group/title and write as one transaction.
    return this.prisma.$transaction(async tx=>{
      const key = JSON.stringify([dto.templeId,dto.groupId??null,title]);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`;
      const existing=await tx.event.findFirst({where:{
        templeId:dto.templeId,groupId:dto.groupId??null,title,
        startsAt:{in:dates.map(d=>d.startsAt)},
      },select:{id:true}});
      if(existing)throw new BadRequestException('An occurrence already exists; no new events created');
      const result=await tx.event.createMany({data:rows});
      return {...result,seriesId};
    });
  }

  private async readableWhere(viewerUserId: string) {
    const { accessibleUserIds, currentUser } =
      await this.accessScopeService.getReadableScope(viewerUserId);

    const where: Prisma.EventWhereInput = {
      isActive: true,
    };

    if (currentUser.role !== 'SUPER_ADMIN' && currentUser.role !== 'CIRCLE_LEADER') {
      const memberships = await this.prisma.groupMember.findMany({
        where:{userId:viewerUserId,group:{isActive:true}},
        select:{groupId:true,group:{select:{templeId:true}}},
      });
      const enrollment=await this.prisma.programMember.findMany({
        where:{userId:viewerUserId,isActive:true,batch:{isActive:true,group:{isActive:true}}},
        select:{batch:{select:{group:{select:{id:true,templeId:true}}}}},
      });
      const linked=enrollment.flatMap(m=>m.batch.group?[m.batch.group]:[]);
      const groupIds=[...new Set([...memberships.map(m=>m.groupId),...linked.map(g=>g.id)])];
      const templeIds=[...new Set([...memberships.map(m=>m.group.templeId),...linked.map(g=>g.templeId)])];
      const clauses: Prisma.EventWhereInput[] = [
        {groupId:{in:groupIds}},
        {groupId:null,templeId:{in:templeIds}},
      ];
      // Members can see their assigned group and congregation. Leadership
      // management scope continues to cover the events they manage.
      if(currentUser.role!=='DEVOTEE'){
        clauses.push({createdByUserId:{in:accessibleUserIds??[viewerUserId]},...(currentUser.treeId?{treeId:currentUser.treeId}:{})});
      }
      where.OR=clauses;
    }

    return {where,currentUser,accessibleUserIds};
  }

  async findAllScoped(viewerUserId: string) {
    const {where,currentUser,accessibleUserIds}=await this.readableWhere(viewerUserId);
    const events=await this.prisma.event.findMany({
      where,
      orderBy: { startsAt: 'asc' },
      include: {
        temple: true,
        group: true,
        createdByUser: {select:{id:true,fullName:true}},
        registrations:{where:{userId:viewerUserId},select:{status:true}},
        _count:{select:{registrations:true}},
      },
    });
    return events.map(({registrations,_count,...event})=>({
      ...event,
      rsvpStatus:registrations[0]?.status??null,
      registrationCount:currentUser.role==='SUPER_ADMIN'||event.createdByUserId===viewerUserId||
        (currentUser.role!=='DEVOTEE'&&accessibleUserIds!==null&&event.createdByUserId!==null&&accessibleUserIds.includes(event.createdByUserId))
        ?_count.registrations:undefined,
    }));
  }

  async setRsvp(eventId:string, viewerUserId:string, status:'going'|'interested'|'none'){
    const {where}=await this.readableWhere(viewerUserId);
    const event=await this.prisma.event.findFirst({where:{AND:[where,{id:eventId}]},select:{id:true,endsAt:true}});
    if(!event)throw new NotFoundException('Event not available');
    if(status==='none'){
      await this.prisma.eventRegistration.deleteMany({where:{eventId,userId:viewerUserId}});
      return {rsvpStatus:null};
    }
    if(event.endsAt<=new Date())throw new BadRequestException('This programme has ended');
    if(status!=='going'&&status!=='interested')throw new BadRequestException('Invalid RSVP status');
    const row=await this.prisma.eventRegistration.upsert({
      where:{eventId_userId:{eventId,userId:viewerUserId}},
      create:{eventId,userId:viewerUserId,status},update:{status},
      select:{status:true},
    });
    return {rsvpStatus:row.status};
  }

  async cancelSeries(seriesId:string,viewerUserId:string){
    const user=await this.accessScopeService.getUserOrThrow(viewerUserId);
    if(!user.isActive||user.role!=='SUPER_ADMIN')throw new ForbiddenException('Active super administrator required');
    return this.prisma.event.updateMany({where:{seriesId,isActive:true,startsAt:{gt:new Date()}},data:{isActive:false}});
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
      featured?: boolean;
      meetingUrl?: string | null;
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

    if(!currentUser.isActive||currentUser.role==='DEVOTEE')throw new ForbiddenException('Active leader required');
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

    this.validateTimes(data.startsAt??event.startsAt,data.endsAt??event.endsAt);
    if(data.title!==undefined&&(typeof data.title!=='string'||!data.title.trim()))throw new BadRequestException('Title is required');
    if(data.templeId!==undefined||data.groupId!==undefined){
      const templeId=data.templeId??event.templeId;
      const groupId=data.groupId!==undefined?data.groupId:event.groupId;
      await this.validateTarget(templeId,groupId);
      if(templeId!==event.templeId||groupId!==event.groupId)await this.authorizeTarget(viewerUserId,currentUser.role,templeId,groupId);
    }
    return this.prisma.event.update({
      where: { id: eventId },
      data: {
        templeId: data.templeId ?? event.templeId,
        groupId: data.groupId !== undefined ? data.groupId : event.groupId,
        category: data.category ?? event.category,
        title: data.title?.trim() ?? event.title,
        description:
          data.description !== undefined ? data.description : event.description,
        posterImageUrl:
          data.posterImageUrl !== undefined
            ? data.posterImageUrl
            : event.posterImageUrl,
        featured: data.featured ?? event.featured,
        meetingUrl: data.meetingUrl !== undefined ? this.meetingLink(data.meetingUrl) : event.meetingUrl,
        eventMode: data.eventMode ?? event.eventMode,
        locationName:
          data.locationName !== undefined
            ? data.locationName
            : event.locationName,
        startsAt: data.startsAt ?? event.startsAt,
        endsAt: data.endsAt ?? event.endsAt,
        attendanceMode: data.attendanceMode ?? event.attendanceMode,
        isActive: data.isActive ?? event.isActive,
      },
      include: {
        temple: true,
        group: true,
        createdByUser: {select:{id:true,fullName:true}},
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
