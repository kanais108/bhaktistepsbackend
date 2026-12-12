import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { catalogue } from './catalogue';
import { devotionalMemberIds } from '../authz/devotional-member-scope';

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
    const [progress, logs, totals, ticks] = await Promise.all([
      this.db.libraryProgress.findMany({where:{userId}}),
      this.db.libraryReading.findMany({where:{userId,entryDate:date}}),
      this.db.libraryReading.groupBy({by:['bookKey'],where:{userId},_sum:{minutes:true}}),
      this.db.$queryRaw<Array<{book_key:string;minutes:number}>>`SELECT book_key,count(*)::int AS minutes FROM public.library_reading_ticks WHERE user_id=${userId}::uuid AND entry_date=${date}::date GROUP BY book_key`,
    ]);
    return catalogue.map(book=>({...book,progress:progress.find(p=>p.bookKey===book.key)??null,
      minutesToday:logs.find(p=>p.bookKey===book.key)?.minutes??0,
      automaticMinutesToday:ticks.find(t=>t.book_key===book.key)?.minutes??0,
      physicalMinutesToday:Math.max(0,(logs.find(p=>p.bookKey===book.key)?.minutes??0)-(ticks.find(t=>t.book_key===book.key)?.minutes??0)),
      totalMinutes:totals.find(p=>p.bookKey===book.key)?._sum.minutes??0}));
  }
  private progressData(key:string,input:Record<string,unknown>) {
    const book=this.book(key);
    if (typeof input.status !== 'string' || !['NOT_STARTED','READING','COMPLETED'].includes(input.status)) throw new BadRequestException('Invalid reading status');
    const position = input.position == null || input.position === '' ? null : input.position;
    if (position !== null && (typeof position !== 'string' || position.length>200)) throw new BadRequestException('Invalid reading position');
    let completedUnits = input.completedUnits == null ? null : checkedInt(input.completedUnits,0,book.units??10000,'Completed units');
    if (input.status === 'COMPLETED' && book.units !== null) completedUnits=book.units;
    if (input.status === 'NOT_STARTED') completedUnits=0;
    const bookmarkUrl=safeBookmark(input.bookmarkUrl,book.url);
    return {status:input.status,position:position as string|null,completedUnits,bookmarkUrl};
  }
  async saveProgress(userId:string,key:string,input:Record<string,unknown>) {
    await this.active(userId);
    const data=this.progressData(key,input);
    return this.db.libraryProgress.upsert({where:{userId_bookKey:{userId,bookKey:key}},update:data,create:{userId,bookKey:key,...data}});
  }
  private readingData(key:string,input:Record<string,unknown>) {
    this.book(key);
    const entryDate=dateKey(input.entryDate), minutes=checkedInt(input.minutes,0,1440,'Reading minutes');
    // Day keys are local calendar dates; allow at most tomorrow in UTC for time-zone differences.
    if (entryDate.getTime() > Date.now()+86400000) throw new BadRequestException('Date cannot be in the future');
    return {entryDate,minutes};
  }
  async saveReading(userId:string,key:string,input:Record<string,unknown>){
    await this.active(userId);
    const {entryDate,minutes}=this.readingData(key,input);
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${userId},0))) AS lock_row`;
      const rows=await tx.$queryRaw<Array<{n:number}>>`SELECT count(*)::int AS n FROM public.library_reading_ticks WHERE user_id=${userId}::uuid AND book_key=${key} AND entry_date=${entryDate}::date`;
      const auto=rows[0]?.n??0;
      const total=Math.min(1440,input.physicalOnly===true?minutes+auto:Math.max(minutes,auto));
      return tx.libraryReading.upsert({where:{userId_bookKey_entryDate:{userId,bookKey:key,entryDate}},update:{minutes:total},create:{userId,bookKey:key,entryDate,minutes:total}});
    });
  }
  async saveEntry(userId:string,key:string,input:Record<string,unknown>){
    await this.active(userId);
    const progress=this.progressData(key,input);
    const {entryDate,minutes}=this.readingData(key,input);
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${userId},0))) AS lock_row`;
      const rows=await tx.$queryRaw<Array<{n:number}>>`SELECT count(*)::int AS n FROM public.library_reading_ticks WHERE user_id=${userId}::uuid AND book_key=${key} AND entry_date=${entryDate}::date`;
      const auto=rows[0]?.n??0;
      const total=Math.min(1440,input.physicalOnly===true?minutes+auto:Math.max(minutes,auto));
      const savedProgress=await tx.libraryProgress.upsert({where:{userId_bookKey:{userId,bookKey:key}},update:progress,create:{userId,bookKey:key,...progress}});
      const savedReading=await tx.libraryReading.upsert({where:{userId_bookKey_entryDate:{userId,bookKey:key,entryDate}},update:{minutes:total},create:{userId,bookKey:key,entryDate,minutes:total}});
      return {progress:savedProgress,reading:savedReading};
    });
  }
  async saveTick(userId:string,key:string,input:Record<string,unknown>){
    await this.active(userId); this.book(key);
    const entryDate=dateKey(input.entryDate);
    if(typeof input.tickAt!=='string')throw new BadRequestException('Invalid reading interval');
    const tick=new Date(input.tickAt),now=Date.now();
    if(!Number.isFinite(tick.getTime())||tick.getTime()%60000!==0||tick.getTime()>now||tick.getTime()<now-7*86400000||Math.abs(entryDate.getTime()-tick.getTime())>2*86400000)throw new BadRequestException('Invalid reading interval');
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${userId},0))) AS lock_row`;
      const inserted=await tx.$executeRaw`INSERT INTO public.library_reading_ticks(user_id,tick_at,book_key,entry_date) VALUES (${userId}::uuid,${tick},${key},${entryDate}::date) ON CONFLICT DO NOTHING`;
      if(inserted===1)await tx.$executeRaw`INSERT INTO public.library_reading(user_id,book_key,entry_date,minutes,updated_at) VALUES (${userId}::uuid,${key},${entryDate}::date,1,now()) ON CONFLICT(user_id,book_key,entry_date) DO UPDATE SET minutes=LEAST(1440,library_reading.minutes+1),updated_at=now()`;
      return {accepted:inserted===1};
    });
  }
  async history(userId:string,key:string) {
    await this.active(userId); this.book(key);
    return this.db.libraryReading.findMany({where:{userId,bookKey:key},orderBy:{entryDate:'desc'},take:90});
  }
  async report(actorId:string,memberId?:string,from?:string,to?:string) {
    const actor=await this.active(actorId);
    const ids=await devotionalMemberIds(this.db,actor);
    if(memberId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(memberId))throw new BadRequestException('Invalid member ID');
    if(memberId&&ids&&!ids.includes(memberId))throw new ForbiddenException('Member outside your scope');
    const userWhere=memberId?{userId:memberId}:ids?{userId:{in:ids}}:{};
    const end=dateKey(to??new Date().toISOString().slice(0,10)),start=dateKey(from??new Date(end.getTime()-29*86400000).toISOString().slice(0,10));
    if(start>end||end.getTime()-start.getTime()>366*86400000)throw new BadRequestException('Choose up to one year');
    const [progress,reading]=await Promise.all([
      this.db.libraryProgress.findMany({where:userWhere,include:{user:{select:{fullName:true}}},orderBy:{updatedAt:'desc'},take:5000}),
      this.db.libraryReading.groupBy({by:['userId','bookKey'],where:{...userWhere,entryDate:{gte:start,lte:end}},_sum:{minutes:true}}),
    ]);
    const users=await this.db.user.findMany({where:{id:{in:[...new Set(reading.map(r=>r.userId))]}},select:{id:true,fullName:true}});
    return {progress:progress.map(p=>({...p,bookTitle:catalogue.find(b=>b.key===p.bookKey)?.title??p.bookKey})),reading:reading.map(r=>({...r,bookTitle:catalogue.find(b=>b.key===r.bookKey)?.title??r.bookKey,fullName:users.find(u=>u.id===r.userId)?.fullName??'',minutes:r._sum.minutes??0}))};
  }
}
