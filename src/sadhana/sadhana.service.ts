import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { Resend } from 'resend';

import { PrismaService } from '../prisma/prisma.service';
import { CreateSadhanaDto } from './dto/create-sadhana.dto';
import { checkedInt, dateKey } from '../library/library.service';
import { catalogue } from '../library/catalogue';
import { devotionalMemberIds } from '../authz/devotional-member-scope';
import { appendMonthlyTracker } from './monthly-tracker';
import { leadershipOverview } from './leadership-overview';

type SadhanaReportScope = 'me' | 'members';

type BuildSadhanaReportInput = {
  requesterUserId: string;
  memberUserId?: string;
  scope: SadhanaReportScope;
  fromDate?: string;
  toDate?: string;
};

type EmailSadhanaReportInput = BuildSadhanaReportInput & {
  recipientEmail: string;
};

type SadhanaReportFile = {
  filename: string;
  buffer: Buffer;
};

type MemberSadhanaHistoryInput = {
  facilitatorUserId: string;
  memberUserId: string;
  fromDate?: string;
  toDate?: string;
};

@Injectable()
export class SadhanaService {
  private readonly resend = new Resend(process.env.RESEND_API_KEY);

  constructor(private readonly prisma: PrismaService) {}

  async create(createSadhanaDto: CreateSadhanaDto) {
    await this.assertActive(createSadhanaDto.userId);
    this.validateEnhanced(createSadhanaDto);
    try {
      return await this.prisma.sadhana.create({
        data: this.toSadhanaData(createSadhanaDto),
        include: {
          user: true,
        },
      });
    } catch (error) {
      this.handlePrismaWriteError(error);
    }
  }

  async update(id: string, updateSadhanaDto: CreateSadhanaDto) {
    await this.assertActive(updateSadhanaDto.userId);
    const existing = await this.prisma.sadhana.findUnique({where:{id}});
    if (!existing || existing.userId !== updateSadhanaDto.userId) throw new NotFoundException('Sadhana entry not found');
    if (this.dateKey(existing.entryDate) !== updateSadhanaDto.entryDate) throw new BadRequestException('Select the correct entry date');
    this.validateEnhanced(updateSadhanaDto,existing);
    try {
      return await this.prisma.sadhana.update({
        where: { id },
        data: this.toSadhanaData(updateSadhanaDto),
        include: {
          user: true,
        },
      });
    } catch (error) {
      this.handlePrismaWriteError(error);
    }
  }

  async assertActive(userId:string) {
    const user = await this.prisma.user.findUnique({where:{id:userId},select:{id:true,isActive:true,role:true}});
    if (!user?.isActive) throw new ForbiddenException('Active account required');
    return user;
  }
  async findAll(userId:string) {
    const actor=await this.assertActive(userId);
    if (actor.role!=='SUPER_ADMIN'&&actor.role!=='CIRCLE_LEADER') throw new ForbiddenException('Use your own history');
    return this.attachReading(await this.prisma.sadhana.findMany({orderBy:{entryDate:'desc'},include:{user:true},take:5000}));
  }

  private validateEnhanced(dto:CreateSadhanaDto,existing?:{japaRounds:number;japaBefore6:number|null;japaBy10:number|null}) {
    dateKey(dto.entryDate);
    const total=checkedInt(dto.japaRounds??existing?.japaRounds??0,0,64,'Total rounds');
    const before=dto.japaBefore6===undefined?existing?.japaBefore6:dto.japaBefore6;
    const by10=dto.japaBy10===undefined?existing?.japaBy10:dto.japaBy10;
    if(before!=null)checkedInt(before,0,total,'Rounds before 6 AM');
    if(by10!=null)checkedInt(by10,0,total,'Rounds by 10 AM');
    if(before!=null&&by10!=null&&before>by10)throw new BadRequestException('Morning checkpoints must be cumulative');
    if(dto.japaTarget!=null)checkedInt(dto.japaTarget,1,64,'Daily target');
    for(const key of ['hearingPrabhupadaMinutes','hearingGuruMinutes','hearingOtherMinutes','readingMinutes','serviceMinutes'] as const)
      if(dto[key]!=null)checkedInt(dto[key],0,1440,key);
    for(const key of ['homeArati','preaching','mentorMeeting','festivalFeast','morning430','morning700','humilityService'] as const)
      if(dto[key]!=null&&typeof dto[key]!=='boolean')throw new BadRequestException('Invalid '+key);
    if(dto.serviceCategory!=null&&(!['Temple service','Preaching','Book distribution','Deity service','Congregational service','Other service'].includes(dto.serviceCategory)))throw new BadRequestException('Invalid service category');
    for (const [label, time] of [
      ['Sleep time', dto.sleptAt],
      ['Wake-up time', dto.wokeUpAt],
    ] as const) {
      if (time != null && (time.length !== 5 || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time))) {
        throw new BadRequestException(label + ': use HH:mm time (24-hour format)');
      }
    }
  }

  async libraryMinutes(userId:string,day:string) {
    const result=await this.prisma.libraryReading.aggregate({where:{userId,entryDate:dateKey(day)},_sum:{minutes:true}});
    return result._sum.minutes??0;
  }

  private async attachReading<T extends {userId:string;entryDate:Date;readingMinutes:number}>(entries:T[]) {
    if(!entries.length)return [];
    const days=entries.map(e=>e.entryDate.getTime());
    const logs=await this.prisma.libraryReading.groupBy({by:['userId','entryDate'],where:{userId:{in:[...new Set(entries.map(e=>e.userId))]},entryDate:{gte:new Date(Math.min(...days)),lte:new Date(Math.max(...days))}},_sum:{minutes:true}});
    const sums=new Map(logs.map(l=>[l.userId+':'+this.dateKey(l.entryDate),l._sum.minutes??0]));
    return entries.map(e=>{const libraryReadingMinutes=sums.get(e.userId+':'+this.dateKey(e.entryDate))??0;return {...e,libraryReadingMinutes,totalReadingMinutes:e.readingMinutes+libraryReadingMinutes};});
  }

  async goals(userId:string,day:string) {
    await this.assertActive(userId);
    const end=dateKey(day), week=new Date(end), fortnight=new Date(end),month=new Date(end);
    week.setUTCDate(week.getUTCDate()-((week.getUTCDay()+6)%7));
    // A rolling 14-day window is explicit and avoids inventing a local programme schedule.
    fortnight.setUTCDate(fortnight.getUTCDate()-13);
    month.setUTCDate(1);
    const from=new Date(Math.min(week.getTime(),fortnight.getTime(),month.getTime()));
    const rows=await this.prisma.sadhana.findMany({where:{userId,entryDate:{gte:from,lte:end}}});
    const w=rows.filter(r=>r.entryDate>=week),f=rows.filter(r=>r.entryDate>=fortnight),m=rows.filter(r=>r.entryDate>=month);
    return {day,weekFrom:this.dateKey(week),fortnightFrom:this.dateKey(fortnight),monthFrom:this.dateKey(month),
      serviceMinutes:w.reduce((n,r)=>n+r.serviceMinutes,0),festivalFeast:w.some(r=>r.festivalFeast===true),
      preaching:f.some(r=>r.preaching===true),mentorMeeting:f.some(r=>r.mentorMeeting===true),
      morning430:m.some(r=>r.morning430===true),morning700:m.some(r=>r.morning700===true),humilityService:m.some(r=>r.humilityService===true)};
  }

  async isSadhanaDoneToday(
    userId: string,
    entryDate?: string,
  ): Promise<boolean> {
    const entry = await this.getTodaySadhanaEntry(userId, entryDate);
    return entry !== null;
  }

  async getTodaySadhanaEntry(userId: string, entryDate?: string) {
    const { startOfDay, endOfDay } = this.dateRange(entryDate);

    const entry = await this.prisma.sadhana.findFirst({
      where: {
        userId,
        entryDate: {
          gte: startOfDay,
          lte: endOfDay,
        },
      },
      orderBy: {
        entryDate: 'desc',
      },
    });
    return entry ? (await this.attachReading([entry]))[0] : null;
  }

  private dateRange(entryDate?: string) {
    const raw = entryDate?.trim();

    if (raw) {
      const [year, month, day] = raw.split('-').map(Number);

      if (!year || !month || !day) {
        throw new BadRequestException('Valid entryDate is required');
      }

      const startOfDay = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
      const endOfDay = new Date(
        Date.UTC(year, month - 1, day, 23, 59, 59, 999),
      );

      return { startOfDay, endOfDay };
    }

    const now = new Date();

    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);

    return { startOfDay, endOfDay };
  }

  async getSadhanaHistory(userId: string) {
    return this.attachReading(await this.prisma.sadhana.findMany({
      where: { userId },
      orderBy: { entryDate: 'desc' },
      take: 30,
    }));
  }

  async getLeadershipOverview(actorId: string, day: unknown, days: unknown) {
    return leadershipOverview(this.prisma, actorId, day, days);
  }

  async getMemberSadhanaHistory(input: MemberSadhanaHistoryInput) {
    const { fromDate, toDate } = this.reportDateRange(
      input.fromDate,
      input.toDate,
    );

    const accessibleUserIds = await this.resolveReportUserIds({
      requesterUserId: input.facilitatorUserId,
      memberUserId: input.memberUserId,
      scope: 'members',
      fromDate: input.fromDate,
      toDate: input.toDate,
    });

    if (!accessibleUserIds.includes(input.memberUserId)) {
      throw new ForbiddenException(
        'You are not allowed to view this member Sadhana history',
      );
    }

    const rawEntries = await this.prisma.sadhana.findMany({
      where: {
        userId: input.memberUserId,
        entryDate: {
          gte: fromDate,
          lte: toDate,
        },
      },
      orderBy: {
        entryDate: 'desc',
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
          },
        },
      },
    });

    const entries = await this.attachReading(rawEntries);
    const totalEntries = entries.length;
    const totalJapaRounds = entries.reduce(
      (sum, entry) => sum + entry.japaRounds,
      0,
    );
    const allReading=await this.prisma.libraryReading.aggregate({where:{userId:input.memberUserId,entryDate:{gte:fromDate,lte:toDate}},_sum:{minutes:true}});
    const totalReadingMinutes=entries.reduce((sum,entry)=>sum+entry.readingMinutes,0)+(allReading._sum.minutes??0);
    const totalServiceMinutes = entries.reduce(
      (sum, entry) => sum + entry.serviceMinutes,
      0,
    );

    return {
      fromDate: this.dateKey(fromDate),
      toDate: this.dateKey(toDate),
      memberUserId: input.memberUserId,
      summary: {
        totalEntries,
        averageJapaRounds:
          totalEntries === 0
            ? 0
            : Number((totalJapaRounds / totalEntries).toFixed(2)),
        totalJapaRounds,
        totalReadingMinutes,
        totalServiceMinutes,
        mangalaAratiCount: entries.filter((entry) => entry.mangalaArati).length,
        tulasiPujaCount: entries.filter((entry) => entry.tulasiPuja).length,
        guruPujaCount: entries.filter((entry) => entry.guruPuja).length,
        bhagavatamClassCount: entries.filter((entry) => entry.bhagavatamClass)
          .length,
      },
      entries: entries.map((entry) => ({
        id: entry.id,
        userId: entry.userId,
        entryDate: this.dateKey(entry.entryDate),
        japaRounds: entry.japaRounds,
        japaBefore6: entry.japaBefore6,
        japaBy10: entry.japaBy10,
        japaTarget: entry.japaTarget,
        hearingPrabhupadaMinutes: entry.hearingPrabhupadaMinutes,
        hearingGuruMinutes: entry.hearingGuruMinutes,
        hearingOtherMinutes: entry.hearingOtherMinutes,
        homeArati: entry.homeArati,
        preaching: entry.preaching,
        mentorMeeting: entry.mentorMeeting,
        festivalFeast: entry.festivalFeast,
        morning430: entry.morning430,
        morning700: entry.morning700,
        humilityService: entry.humilityService,
        serviceCategory: entry.serviceCategory,
        libraryReadingMinutes: entry.libraryReadingMinutes,
        totalReadingMinutes: entry.totalReadingMinutes,
        mangalaArati: entry.mangalaArati,
        tulasiPuja: entry.tulasiPuja,
        guruPuja: entry.guruPuja,
        bhagavatamClass: entry.bhagavatamClass,
        readingMinutes: entry.readingMinutes,
        serviceMinutes: entry.serviceMinutes,
        sleptAt: entry.sleptAt,
        wokeUpAt: entry.wokeUpAt,
        notes: entry.notes,
        createdAt: this.formatDateTime(entry.createdAt),
        updatedAt: this.formatDateTime(entry.updatedAt),
        user: entry.user,
      })),
    };
  }

  async getSadhanaStreak(userId: string, entryDate?: string): Promise<number> {
    const entries = await this.prisma.sadhana.findMany({
      where: { userId },
      select: { entryDate: true },
      orderBy: { entryDate: 'desc' },
      take: 365,
    });

    if (entries.length === 0) {
      return 0;
    }

    const dayKeys = new Set(
      entries.map((entry) => this.dateKey(entry.entryDate)),
    );

    let currentKey = entryDate?.trim();

    if (!currentKey) {
      currentKey = this.dateKey(new Date());
    }

    if (!this.isValidDateKey(currentKey)) {
      throw new BadRequestException('Valid entryDate is required');
    }

    const yesterdayKey = this.shiftDateKey(currentKey, -1);

    if (!dayKeys.has(currentKey)) {
      if (dayKeys.has(yesterdayKey)) {
        currentKey = yesterdayKey;
      } else {
        return 0;
      }
    }

    let streak = 0;

    while (dayKeys.has(currentKey)) {
      streak++;
      currentKey = this.shiftDateKey(currentKey, -1);
    }

    return streak;
  }

  async buildSadhanaReport(
    input: BuildSadhanaReportInput,
  ): Promise<SadhanaReportFile> {
    const { fromDate, toDate } = this.reportDateRange(
      input.fromDate,
      input.toDate,
    );

    const accessibleUserIds = await this.resolveReportUserIds(input);

    const rawEntries = await this.prisma.sadhana.findMany({
      where: {
        userId: {
          in: accessibleUserIds,
        },
        entryDate: {
          gte: fromDate,
          lte: toDate,
        },
      },
      orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }],
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
          },
        },
      },
    });

    const entries = await this.attachReading(rawEntries);
    const isMyReport = input.scope === 'me';

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Bhakti Steps';
    workbook.created = new Date();
    workbook.modified = new Date();

    const detailsSheet = workbook.addWorksheet('Sadhana Details');

    detailsSheet.columns = isMyReport
      ? [
          { header: 'Date', key: 'date', width: 16 },
          { header: 'Japa Rounds', key: 'japaRounds', width: 14 },
          { header: 'Before 6 AM', key: 'japaBefore6', width: 19 },
          { header: 'By 10 AM', key: 'japaBy10', width: 19 },
          { header: 'Japa target', key: 'japaTarget', width: 19 },
          { header: 'Prabhupada hearing min', key: 'hearingPrabhupadaMinutes', width: 19 },
          { header: 'Guru hearing min', key: 'hearingGuruMinutes', width: 19 },
          { header: 'Other hearing min', key: 'hearingOtherMinutes', width: 19 },
          { header: 'Home arati', key: 'homeArati', width: 19 },
          { header: 'Preaching', key: 'preaching', width: 19 },
          { header: 'Mentee meeting', key: 'mentorMeeting', width: 19 },
          { header: 'Festival / Sunday feast', key: 'festivalFeast', width: 19 },
          { header: 'Morning 4:30', key: 'morning430', width: 19 },
          { header: 'Morning 7:00', key: 'morning700', width: 19 },
          { header: 'Humility service', key: 'humilityService', width: 19 },
          { header: 'Service category', key: 'serviceCategory', width: 19 },
          { header: 'Library reading min', key: 'libraryReadingMinutes', width: 20 },
          { header: 'Combined reading min', key: 'totalReadingMinutes', width: 20 },
          { header: 'Mangala Arati', key: 'mangalaArati', width: 16 },
          { header: 'Tulasi Puja', key: 'tulasiPuja', width: 14 },
          { header: 'Guru Puja', key: 'guruPuja', width: 14 },
          { header: 'Bhagavatam Class', key: 'bhagavatamClass', width: 20 },
          { header: 'Reading Minutes', key: 'readingMinutes', width: 18 },
          { header: 'Service Minutes', key: 'serviceMinutes', width: 18 },
          { header: 'Slept At', key: 'sleptAt', width: 12 },
          { header: 'Woke Up At', key: 'wokeUpAt', width: 12 },
          { header: 'Notes', key: 'notes', width: 40 },
          { header: 'Submitted At', key: 'submittedAt', width: 22 },
          { header: 'Updated At', key: 'updatedAt', width: 22 },
        ]
      : [
          { header: 'Date', key: 'date', width: 16 },
          { header: 'Devotee Name', key: 'devoteeName', width: 26 },
          { header: 'Japa Rounds', key: 'japaRounds', width: 14 },
          { header: 'Before 6 AM', key: 'japaBefore6', width: 19 },
          { header: 'By 10 AM', key: 'japaBy10', width: 19 },
          { header: 'Japa target', key: 'japaTarget', width: 19 },
          { header: 'Prabhupada hearing min', key: 'hearingPrabhupadaMinutes', width: 19 },
          { header: 'Guru hearing min', key: 'hearingGuruMinutes', width: 19 },
          { header: 'Other hearing min', key: 'hearingOtherMinutes', width: 19 },
          { header: 'Home arati', key: 'homeArati', width: 19 },
          { header: 'Preaching', key: 'preaching', width: 19 },
          { header: 'Mentee meeting', key: 'mentorMeeting', width: 19 },
          { header: 'Festival / Sunday feast', key: 'festivalFeast', width: 19 },
          { header: 'Morning 4:30', key: 'morning430', width: 19 },
          { header: 'Morning 7:00', key: 'morning700', width: 19 },
          { header: 'Humility service', key: 'humilityService', width: 19 },
          { header: 'Service category', key: 'serviceCategory', width: 19 },
          { header: 'Library reading min', key: 'libraryReadingMinutes', width: 20 },
          { header: 'Combined reading min', key: 'totalReadingMinutes', width: 20 },
          { header: 'Mangala Arati', key: 'mangalaArati', width: 16 },
          { header: 'Tulasi Puja', key: 'tulasiPuja', width: 14 },
          { header: 'Guru Puja', key: 'guruPuja', width: 14 },
          { header: 'Bhagavatam Class', key: 'bhagavatamClass', width: 20 },
          { header: 'Reading Minutes', key: 'readingMinutes', width: 18 },
          { header: 'Service Minutes', key: 'serviceMinutes', width: 18 },
          { header: 'Slept At', key: 'sleptAt', width: 12 },
          { header: 'Woke Up At', key: 'wokeUpAt', width: 12 },
          { header: 'Notes', key: 'notes', width: 40 },
          { header: 'Submitted At', key: 'submittedAt', width: 22 },
          { header: 'Updated At', key: 'updatedAt', width: 22 },
        ];

    for (const entry of entries) {
      const baseRow = {
        date: this.dateKey(entry.entryDate),
        japaRounds: entry.japaRounds,
        japaBefore6: entry.japaBefore6??'',
        japaBy10: entry.japaBy10??'',
        japaTarget: entry.japaTarget??'',
        hearingPrabhupadaMinutes: entry.hearingPrabhupadaMinutes??'',
        hearingGuruMinutes: entry.hearingGuruMinutes??'',
        hearingOtherMinutes: entry.hearingOtherMinutes??'',
        homeArati: entry.homeArati==null?'':this.yesNo(entry.homeArati),
        preaching: entry.preaching==null?'':this.yesNo(entry.preaching),
        mentorMeeting: entry.mentorMeeting==null?'':this.yesNo(entry.mentorMeeting),
        festivalFeast: entry.festivalFeast==null?'':this.yesNo(entry.festivalFeast),
        morning430: entry.morning430==null?'':this.yesNo(entry.morning430),
        morning700: entry.morning700==null?'':this.yesNo(entry.morning700),
        humilityService: entry.humilityService==null?'':this.yesNo(entry.humilityService),
        serviceCategory: entry.serviceCategory??'',
        libraryReadingMinutes: entry.libraryReadingMinutes,
        totalReadingMinutes: entry.totalReadingMinutes,
        mangalaArati: this.yesNo(entry.mangalaArati),
        tulasiPuja: this.yesNo(entry.tulasiPuja),
        guruPuja: this.yesNo(entry.guruPuja),
        bhagavatamClass: this.yesNo(entry.bhagavatamClass),
        readingMinutes: entry.readingMinutes,
        serviceMinutes: entry.serviceMinutes,
        sleptAt: entry.sleptAt ?? '',
        wokeUpAt: entry.wokeUpAt ?? '',
        notes: entry.notes ?? '',
        submittedAt: this.formatDateTime(entry.createdAt),
        updatedAt: this.formatDateTime(entry.updatedAt),
      };

      detailsSheet.addRow(
        isMyReport
          ? baseRow
          : {
              ...baseRow,
              devoteeName: entry.user.fullName,
            },
      );
    }

    this.styleWorksheet(detailsSheet);

    const summarySheet = workbook.addWorksheet('Summary');

    summarySheet.columns = [
      { header: 'Devotee Name', key: 'fullName', width: 26 },
      { header: 'Email', key: 'email', width: 34 },
      { header: 'Days Submitted', key: 'daysSubmitted', width: 16 },
      { header: 'Average Japa Rounds', key: 'averageJapaRounds', width: 20 },
      {
        header: 'Total Reading Minutes',
        key: 'totalReadingMinutes',
        width: 22,
      },
      {
        header: 'Total Service Minutes',
        key: 'totalServiceMinutes',
        width: 22,
      },
      { header: 'Mangala Arati Count', key: 'mangalaAratiCount', width: 20 },
      { header: 'Tulasi Puja Count', key: 'tulasiPujaCount', width: 18 },
      { header: 'Guru Puja Count', key: 'guruPujaCount', width: 18 },
      {
        header: 'Bhagavatam Class Count',
        key: 'bhagavatamClassCount',
        width: 24,
      },
    ];

    const summary = new Map<
      string,
      {
        fullName: string;
        email: string;
        daysSubmitted: number;
        totalJapaRounds: number;
        totalReadingMinutes: number;
        totalServiceMinutes: number;
        mangalaAratiCount: number;
        tulasiPujaCount: number;
        guruPujaCount: number;
        bhagavatamClassCount: number;
      }
    >();

    for (const entry of entries) {
      const existing = summary.get(entry.userId) ?? {
        fullName: entry.user.fullName,
        email: entry.user.email,
        daysSubmitted: 0,
        totalJapaRounds: 0,
        totalReadingMinutes: 0,
        totalServiceMinutes: 0,
        mangalaAratiCount: 0,
        tulasiPujaCount: 0,
        guruPujaCount: 0,
        bhagavatamClassCount: 0,
      };

      existing.daysSubmitted += 1;
      existing.totalJapaRounds += entry.japaRounds;
      existing.totalReadingMinutes += entry.totalReadingMinutes;
      existing.totalServiceMinutes += entry.serviceMinutes;
      existing.mangalaAratiCount += entry.mangalaArati ? 1 : 0;
      existing.tulasiPujaCount += entry.tulasiPuja ? 1 : 0;
      existing.guruPujaCount += entry.guruPuja ? 1 : 0;
      existing.bhagavatamClassCount += entry.bhagavatamClass ? 1 : 0;

      summary.set(entry.userId, existing);
    }

    const logs=await this.prisma.libraryReading.findMany({where:{userId:{in:accessibleUserIds},entryDate:{gte:fromDate,lte:toDate},minutes:{gt:0}},include:{user:{select:{fullName:true,email:true}}},orderBy:{entryDate:'asc'}});
    const submitted=new Set(entries.map(e=>e.userId+':'+this.dateKey(e.entryDate)));
    // Include library-only days in reading totals but never count them as submitted Sadhana.
    for(const log of logs){
      if(submitted.has(log.userId+':'+this.dateKey(log.entryDate)))continue;
      const item=summary.get(log.userId)??{fullName:log.user.fullName,email:log.user.email,daysSubmitted:0,totalJapaRounds:0,totalReadingMinutes:0,totalServiceMinutes:0,mangalaAratiCount:0,tulasiPujaCount:0,guruPujaCount:0,bhagavatamClassCount:0};
      item.totalReadingMinutes+=log.minutes;summary.set(log.userId,item);
    }
    for (const item of summary.values()) {
      summarySheet.addRow({
        fullName: item.fullName,
        email: item.email,
        daysSubmitted: item.daysSubmitted,
        averageJapaRounds:
          item.daysSubmitted === 0
            ? 0
            : Number((item.totalJapaRounds / item.daysSubmitted).toFixed(2)),
        totalReadingMinutes: item.totalReadingMinutes,
        totalServiceMinutes: item.totalServiceMinutes,
        mangalaAratiCount: item.mangalaAratiCount,
        tulasiPujaCount: item.tulasiPujaCount,
        guruPujaCount: item.guruPujaCount,
        bhagavatamClassCount: item.bhagavatamClassCount,
      });
    }

    this.styleWorksheet(summarySheet);
    const readingSheet=workbook.addWorksheet('Library Reading');
    readingSheet.columns=[{header:'Date',key:'date',width:16},{header:'Devotee',key:'name',width:28},{header:'Book',key:'book',width:45},{header:'Minutes',key:'minutes',width:12},{header:'Sadhana submitted',key:'submitted',width:20}];
    for(const log of logs)readingSheet.addRow({date:this.dateKey(log.entryDate),name:log.user.fullName,book:catalogue.find(b=>b.key===log.bookKey)?.title??log.bookKey,minutes:log.minutes,submitted:submitted.has(log.userId+':'+this.dateKey(log.entryDate))?'Yes':'No'});
    this.styleWorksheet(readingSheet);
    appendMonthlyTracker(workbook,entries,logs,fromDate,toDate);

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

    const filenamePrefix =
      input.scope === 'me'
        ? 'bhakti-steps-my-sadhana'
        : 'bhakti-steps-members-sadhana';

    const filename = `${filenamePrefix}-${this.dateKey(fromDate)}-to-${this.dateKey(
      toDate,
    )}.xlsx`;

    return {
      filename,
      buffer,
    };
  }

  async emailSadhanaReport(input: EmailSadhanaReportInput) {
    const from = process.env.RESEND_FROM_EMAIL;

    if (!from) {
      throw new InternalServerErrorException(
        'RESEND_FROM_EMAIL is not configured',
      );
    }

    const report = await this.buildSadhanaReport(input);

    const { fromDate, toDate } = this.reportDateRange(
      input.fromDate,
      input.toDate,
    );

    const { error } = await this.resend.emails.send({
      from,
      to: input.recipientEmail.trim().toLowerCase(),
      subject: 'Bhakti Steps Sadhana Report',
      html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6;">
          <h2>Bhakti Steps Sadhana Report</h2>
          <p>Hare Krishna,</p>
          <p>Please find attached the Sadhana report for the selected date range.</p>
          <p><strong>From:</strong> ${this.dateKey(fromDate)}</p>
          <p><strong>To:</strong> ${this.dateKey(toDate)}</p>
          <p>Your servant,<br/>Bhakti Steps Admin Team</p>
        </div>
      `,
      attachments: [
        {
          filename: report.filename,
          content: report.buffer,
        },
      ],
    });

    if (error) {
      console.error('Resend sadhana report error:', error);
      throw new InternalServerErrorException('Failed to email Sadhana report');
    }

    return {
      message: 'Sadhana report emailed successfully',
    };
  }

  private async resolveReportUserIds(
    input: BuildSadhanaReportInput,
  ): Promise<string[]> {
    const requester = await this.prisma.user.findUnique({
      where: { id: input.requesterUserId },
      select: {
        id: true,
        role: true,
        isActive: true,
      },
    });

    if (!requester || !requester.isActive) {
      throw new NotFoundException('User not found');
    }

    if (input.scope === 'me') {
      return [requester.id];
    }

    if (requester.role === UserRole.SUPER_ADMIN || requester.role === UserRole.CIRCLE_LEADER) {
      if (input.memberUserId) {
        return [input.memberUserId];
      }

      const users = await this.prisma.user.findMany({
        where: { isActive: true },
        select: { id: true },
      });

      return users.map((user) => user.id);
    }

    if (!this.isFacilitatorRole(requester.role)) {
      throw new ForbiddenException(
        'You are not allowed to view member reports',
      );
    }

    const allowedIds = new Set(await devotionalMemberIds(this.prisma,requester)??[requester.id]);

    if (input.memberUserId) {
      if (!allowedIds.has(input.memberUserId)) {
        throw new ForbiddenException(
          'You are not allowed to view this member report',
        );
      }

      return [input.memberUserId];
    }

    return [...allowedIds];
  }

  private isFacilitatorRole(role: UserRole) {
    return (
      role === UserRole.SERVANT_LEADER ||
      role === UserRole.SECTOR_LEADER ||
      role === UserRole.CIRCLE_LEADER
    );
  }

  private reportDateRange(fromDate?: string, toDate?: string) {
    const now = new Date();

    const defaultTo = new Date(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59),
    );

    const defaultFrom = new Date(defaultTo);
    defaultFrom.setUTCDate(defaultFrom.getUTCDate() - 30);
    defaultFrom.setUTCHours(0, 0, 0, 0);

    const from = fromDate
      ? this.parseDateKey(fromDate, 'fromDate')
      : defaultFrom;

    const to = toDate ? this.parseDateKey(toDate, 'toDate', true) : defaultTo;

    if (from > to) {
      throw new BadRequestException('fromDate cannot be after toDate');
    }

    return {
      fromDate: from,
      toDate: to,
    };
  }

  private parseDateKey(value: string, fieldName: string, endOfDay = false) {
    const cleaned = value?.trim();

    if (!cleaned || !this.isValidDateKey(cleaned)) {
      throw new BadRequestException(`Valid ${fieldName} is required`);
    }

    const [year, month, day] = cleaned.split('-').map(Number);

    return new Date(
      Date.UTC(
        year,
        month - 1,
        day,
        endOfDay ? 23 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 999 : 0,
      ),
    );
  }

  private styleWorksheet(sheet: ExcelJS.Worksheet) {
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF2F6FED' },
    };
    sheet.getRow(1).alignment = {
      vertical: 'middle',
      horizontal: 'center',
    };

    sheet.views = [{ state: 'frozen', ySplit: 1 }];

    sheet.eachRow((row) => {
      row.eachCell((cell) => {
        cell.alignment = {
          vertical: 'top',
          wrapText: true,
        };
      });
    });
  }

  private yesNo(value: boolean) {
    return value ? 'Yes' : 'No';
  }

  private formatDateTime(value: Date) {
    return value.toISOString().replace('T', ' ').substring(0, 19);
  }

  private dateKey(date: Date): string {
    return date.toISOString().split('T')[0];
  }

  private isValidDateKey(value: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(value);
  }

  private shiftDateKey(value: string, days: number): string {
    const [year, month, day] = value.split('-').map(Number);

    const date = new Date(Date.UTC(year, month - 1, day));
    date.setUTCDate(date.getUTCDate() + days);

    return date.toISOString().split('T')[0];
  }

  private todayRange() {
    const now = new Date();

    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);

    return { startOfDay, endOfDay };
  }

  private toSadhanaData(dto: CreateSadhanaDto) {
    return {
      userId: dto.userId,
      entryDate: new Date(dto.entryDate),
      japaRounds: dto.japaRounds,
      japaBefore6: dto.japaBefore6,
      japaBy10: dto.japaBy10,
      japaTarget: dto.japaTarget,
      hearingPrabhupadaMinutes: dto.hearingPrabhupadaMinutes,
      hearingGuruMinutes: dto.hearingGuruMinutes,
      hearingOtherMinutes: dto.hearingOtherMinutes,
      homeArati: dto.homeArati,
      preaching: dto.preaching,
      mentorMeeting: dto.mentorMeeting,
      festivalFeast: dto.festivalFeast,
      morning430: dto.morning430,
      morning700: dto.morning700,
      humilityService: dto.humilityService,
      serviceCategory: dto.serviceCategory,
      mangalaArati: dto.mangalaArati ?? false,
      tulasiPuja: dto.tulasiPuja ?? false,
      guruPuja: dto.guruPuja ?? false,
      bhagavatamClass: dto.bhagavatamClass ?? false,
      readingMinutes: dto.readingMinutes ?? 0,
      serviceMinutes: dto.serviceMinutes ?? 0,
      sleptAt: dto.sleptAt ?? null,
      wokeUpAt: dto.wokeUpAt ?? null,
      notes: dto.notes ?? null,
    };
  }

  private handlePrismaWriteError(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'Sadhana already submitted for this user and date',
      );
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2025'
    ) {
      throw new NotFoundException('Sadhana entry not found');
    }

    throw error;
  }
}
