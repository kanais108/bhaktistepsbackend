import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { catalogue } from './catalogue';

export function dateKey(value: unknown): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Use YYYY-MM-DD');
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) throw new BadRequestException('Invalid date');
  return date;
}
export function checkedInt(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new BadRequestException(label + ' must be a whole number between ' + min + ' and ' + max);
  return value;
}
export function safeBookmark(value: unknown, bookUrl: string): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > 500) throw new BadRequestException('Invalid bookmark');
  try {
    const url = new URL(value), root = new URL(bookUrl);
    if (url.origin !== root.origin || url.username || url.password || !(url.pathname === root.pathname.slice(0,-1) || url.pathname.startsWith(root.pathname))) throw Error();
    return url.href;
  } catch { throw new BadRequestException('Use a Vedabase link for this book'); }
}

@Injectable()
export class LibraryService {
  constructor(private readonly db: PrismaService) {}
  async active(userId: string) {
    const user = await this.db.user.findUnique({where:{id:userId},select:{id:true,isActive:true,role:true}});
    if (!user?.isActive) throw new ForbiddenException('Active account required');
    return user;
  }
  private book(key: string) {
    const book = catalogue.find(b=>b.key===key);
    if (!book) throw new NotFoundException('Book not found');
    return book;
  }
  async list(userId: string, day: string) {
    await this.active(userId);
    const date = dateKey(day);
    const [progress, logs, totals] = await Promise.all([
      this.db.libraryProgress.findMany({where:{userId}}),
      this.db.libraryReading.findMany({where:{userId,entryDate:date}}),
      this.db.libraryReading.groupBy({by:['bookKey'],where:{userId},_sum:{minutes:true}}),
    ]);
    return catalogue.map(book=>({...book,progress:progress.find(p=>p.bookKey===book.key)??null,
      minutesToday:logs.find(p=>p.bookKey===book.key)?.minutes??0,
      totalMinutes:totals.find(p=>p.bookKey===book.key)?._sum.minutes??0}));
  }
  async saveProgress(userId: string, key: string, input: Record<string,unknown>) {
    await this.active(userId);
    const book = this.book(key);
    if (typeof input.status !== 'string' || !['NOT_STARTED','READING','COMPLETED'].includes(input.status)) throw new BadRequestException('Invalid reading status');
    const position = input.position == null || input.position === '' ? null : input.position;
    if (position !== null && (typeof position !== 'string' || position.length>200)) throw new BadRequestException('Invalid reading position');
    let completedUnits = input.completedUnits == null ? null : checkedInt(input.completedUnits,0,book.units??10000,'Completed units');
    if (input.status === 'COMPLETED' && book.units !== null) completedUnits=book.units;
    if (input.status === 'NOT_STARTED') completedUnits=0;
    const bookmarkUrl=safeBookmark(input.bookmarkUrl,book.url);
    const data={status:input.status,position:position as string|null,completedUnits,bookmarkUrl};
    return this.db.libraryProgress.upsert({where:{userId_bookKey:{userId,bookKey:key}},update:data,create:{userId,bookKey:key,...data}});
  }
  async saveReading(userId: string,key:string,input:Record<string,unknown>) {
    await this.active(userId); this.book(key);
    const entryDate=dateKey(input.entryDate), minutes=checkedInt(input.minutes,0,1440,'Reading minutes');
    // Day keys are local calendar dates; allow at most tomorrow in UTC for time-zone differences.
    if (entryDate.getTime() > Date.now()+86400000) throw new BadRequestException('Date cannot be in the future');
    return this.db.libraryReading.upsert({where:{userId_bookKey_entryDate:{userId,bookKey:key,entryDate}},
      update:{minutes},create:{userId,bookKey:key,entryDate,minutes}});
  }
  async history(userId:string,key:string) {
    await this.active(userId); this.book(key);
    return this.db.libraryReading.findMany({where:{userId,bookKey:key},orderBy:{entryDate:'desc'},take:90});
  }
  async report(actorId:string,memberId?:string,from?:string,to?:string) {
    const actor=await this.active(actorId);
    let ids: string[]|undefined;
    if (actor.role==='SUPER_ADMIN'||actor.role==='CIRCLE_LEADER') ids=undefined;
    else if(actor.role==='DEVOTEE') ids=[actor.id];
    else {
      const collected=new Set([actor.id]);let frontier=[actor.id];
      for(let i=0;i<10&&frontier.length;i++) {
        const children=await this.db.user.findMany({where:{reportsToUserId:{in:frontier},isActive:true},select:{id:true}});
        const memberships=await this.db.programMember.findMany({where:{isActive:true,batch:{isActive:true,leaderId:{in:frontier}},user:{isActive:true}},select:{userId:true}});
        for(const m of memberships) collected.add(m.userId);
        frontier=children.map(c=>c.id).filter(id=>!collected.has(id));for(const id of frontier)collected.add(id);
      }
      ids=[...collected];
    }
    if(memberId&&ids&&!ids.includes(memberId)) throw new ForbiddenException('Member outside your scope');
    const userWhere=memberId?{userId:memberId}:ids?{userId:{in:ids}}:{};
    const end=dateKey(to??new Date().toISOString().slice(0,10)),start=dateKey(from??new Date(end.getTime()-29*86400000).toISOString().slice(0,10));
    if(start>end||end.getTime()-start.getTime()>366*86400000)throw new BadRequestException('Choose up to one year');
    const [progress,reading]=await Promise.all([
      this.db.libraryProgress.findMany({where:userWhere,include:{user:{select:{fullName:true}}},orderBy:{updatedAt:'desc'},take:5000}),
      this.db.libraryReading.groupBy({by:['userId','bookKey'],where:{...userWhere,entryDate:{gte:start,lte:end}},_sum:{minutes:true}}),
    ]);
    const users=await this.db.user.findMany({where:{id:{in:[...new Set(reading.map(r=>r.userId))]}},select:{id:true,fullName:true}});
    return {progress,reading:reading.map(r=>({...r,fullName:users.find(u=>u.id===r.userId)?.fullName??'',minutes:r._sum.minutes??0}))};
  }
}
