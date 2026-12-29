import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as firebase from 'firebase-admin';
import * as ExcelJS from 'exceljs';
import { Resend } from 'resend';
import { PrismaService } from '../prisma/prisma.service';
import { leadershipOverview } from '../sadhana/leadership-overview';
import { activeActor, careScope, checkedRecipients, uuid } from './leadership-access';
import { checkedMapping, verifyZoomExport } from './zoom-export';

const categories=['Personal meeting','Welcome and orientation','Sadhana review','General follow-up'];
const validText=(value:unknown,max:number)=>{
 if(typeof value!=='string'||!value.trim()||value.trim().length>max)throw new BadRequestException('Invalid message');
 return value.trim();
};
const selectMember={id:true,fullName:true};
@Injectable()
export class LeadershipService {
 constructor(private readonly db:PrismaService){}
 async roster(id:string){
  const allowed=await careScope(this.db,id);
  return this.db.user.findMany({where:{id:{in:allowed},isActive:true,role:'DEVOTEE'},select:selectMember,orderBy:{fullName:'asc'}});
 }
 async care(id:string){
  const allowed=await careScope(this.db,id);
  return this.db.leadershipCareTask.findMany({where:{ownerId:id,memberId:{in:allowed}},include:{member:{select:selectMember}},orderBy:[{completedAt:'desc'},{dueAt:'asc'}],take:300});
 }
 async createCare(id:string,body:any){
  const allowed=await careScope(this.db,id);
  const [memberId]=checkedRecipients([body?.memberId],allowed);
  if(!categories.includes(body?.category))throw new BadRequestException('Choose a follow-up type');
  if(typeof body.dueAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(body.dueAt))throw new BadRequestException('Choose meeting date and time');
  const dueAt=new Date(body.dueAt);
  if(!Number.isFinite(dueAt.getTime())||dueAt.getTime()<Date.now()-60000||dueAt.getTime()>Date.now()+366*86400000)throw new BadRequestException('Choose a future time within one year');
  return this.db.leadershipCareTask.create({data:{ownerId:id,memberId,category:body.category,dueAt},include:{member:{select:selectMember}}});
 }
 async completeCare(id:string,taskId:string){
  if(!uuid(taskId))throw new BadRequestException('Invalid task');
  const allowed=await careScope(this.db,id);
  const result=await this.db.leadershipCareTask.updateMany({where:{id:taskId,ownerId:id,memberId:{in:allowed},completedAt:null},data:{completedAt:new Date()}});
  if(!result.count)throw new NotFoundException('Pending follow-up not found');
  return {success:true};
 }
 async removeCare(id:string,taskId:string){
  if(!uuid(taskId))throw new BadRequestException('Invalid task');
  const allowed=await careScope(this.db,id);
  const result=await this.db.leadershipCareTask.deleteMany({where:{id:taskId,ownerId:id,memberId:{in:allowed}}});
  if(!result.count)throw new NotFoundException('Follow-up not found');
  return {success:true};
 }
 async inbox(id:string){
  await activeActor(this.db,id);
  const rows=await this.db.leadershipInboxItem.findMany({where:{userId:id},select:{readAt:true,announcement:{select:{id:true,title:true,body:true,createdAt:true,owner:{select:{fullName:true}}}}},orderBy:{announcement:{createdAt:'desc'}},take:100});
  return rows.map(r=>({...r.announcement,readAt:r.readAt}));
 }
 async read(id:string,announcementId:string){
  await activeActor(this.db,id);
  if(!uuid(announcementId))throw new BadRequestException('Invalid announcement');
  await this.db.leadershipInboxItem.updateMany({where:{userId:id,announcementId,readAt:null},data:{readAt:new Date()}});
  return {success:true};
 }
 async preferences(id:string){
  await activeActor(this.db,id);
  return {pushEnabled:(await this.db.leadershipPreference.findUnique({where:{userId:id}}))?.pushEnabled??false};
 }
 async setPreference(id:string,enabled:unknown){
  await activeActor(this.db,id);
  if(typeof enabled!=='boolean')throw new BadRequestException('Invalid preference');
  await this.db.leadershipPreference.upsert({where:{userId:id},create:{userId:id,pushEnabled:enabled},update:{pushEnabled:enabled}});
  return {pushEnabled:enabled};
 }
 async sent(id:string){
  await careScope(this.db,id);
  return this.db.leadershipAnnouncement.findMany({where:{ownerId:id},select:{id:true,title:true,body:true,createdAt:true,pushSent:true,pushFailed:true,pushStatus:true,_count:{select:{recipients:true}}},orderBy:{createdAt:'desc'},take:50});
 }
 async announce(id:string,body:any){
  const allowed=await careScope(this.db,id);
  const recipients=checkedRecipients(body?.memberIds,allowed);
  const title=validText(body.title,100),message=validText(body.body,600);
  if(typeof body.requestId!=='string'||!/^[a-f0-9]{32}$/.test(body.requestId))throw new BadRequestException('Invalid request identifier');
  // No implicit audience. One request ID per confirmed send, persisted before push.
  const key={ownerId_requestId:{ownerId:id,requestId:body.requestId as string}};
  let created;
  try {
   created=await this.db.leadershipAnnouncement.create({data:{ownerId:id,requestId:body.requestId,title,body:message,recipients:{create:recipients.map(userId=>({userId}))}},select:{id:true}});
  }catch(e){
   if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002'){
    const prior=await this.db.leadershipAnnouncement.findUnique({where:key,select:{id:true,pushSent:true,pushFailed:true,pushStatus:true,_count:{select:{recipients:true}}}});
    if(prior)return {id:prior.id,recipients:prior._count.recipients,pushSent:prior.pushSent,pushFailed:prior.pushFailed,pushStatus:prior.pushStatus,duplicate:true};
   }
   throw e;
  }
  let pushSent=0,pushFailed=0,pushStatus='not_requested';
  // In-app delivery always succeeds at commit. Optional generic push, no private
  // content on lock screen, no automatic replay after uncertain network delivery.
  if(body.push===true){
   pushStatus='unavailable';
   try {
    if(firebase.apps.length){
     const prefs=await this.db.leadershipPreference.findMany({where:{userId:{in:recipients},pushEnabled:true},select:{userId:true}});
     const tokens=await this.db.deviceToken.findMany({where:{userId:{in:prefs.map(p=>p.userId)},isActive:true,user:{isActive:true}},select:{token:true}});
     pushStatus=tokens.length?'sent':'no_opted_in_devices';
     for(let i=0;i<tokens.length;i+=500){
      const result=await firebase.messaging().sendEachForMulticast({tokens:tokens.slice(i,i+500).map(t=>t.token),notification:{title:'Bhakti Steps',body:'You have a new announcement. Open Bhakti Steps to read it.'},data:{type:'dashboard',eventId:''}});
      pushSent+=result.successCount;pushFailed+=result.failureCount;
     }
     if(pushFailed)pushStatus='partial';
    }
   }catch{pushStatus='uncertain';}
  }
  await this.db.leadershipAnnouncement.update({where:{id:created.id},data:{pushSent,pushFailed,pushStatus}});
  return {id:created.id,recipients:recipients.length,pushSent,pushFailed,pushStatus,duplicate:false};
 }
 async importZoom(id:string,body:any){
  const allowed=await careScope(this.db,id);
  const report=verifyZoomExport(body);
  const matches=checkedMapping(body.matches,report.participants.length);
  checkedRecipients(matches.map(m=>m.memberId),allowed);
  const result=await this.db.leadershipZoomRecord.createMany({data:matches.map(m=>({reportId:report.reportId,participantIndex:m.index,memberId:m.memberId,importedBy:id,sessionDay:report.sessionDay,timezone:report.timezone,minutes:report.participants[m.index].minutes})),skipDuplicates:true});
  return {imported:result.count,duplicates:matches.length-result.count};
 }
 async zoom(id:string){
  const allowed=await careScope(this.db,id);
  return this.db.leadershipZoomRecord.findMany({where:{memberId:{in:allowed}},select:{reportId:true,memberId:true,sessionDay:true,timezone:true,minutes:true,member:{select:selectMember}},orderBy:[{sessionDay:'desc'},{memberId:'asc'}],take:500});
 }
 async emailReport(id:string,day:unknown,days:unknown){
  const actor=await activeActor(this.db,id);
  const account=await this.db.user.findUnique({where:{id:actor.id},select:{email:true}});
  const from=process.env.RESEND_FROM_EMAIL,key=process.env.RESEND_API_KEY;
  if(!from||!key||!account?.email)throw new ServiceUnavailableException('Report email is not configured');
  const buffer=await this.report(id,day,days);
  const result=await new Resend(key).emails.send({
    from,to:account.email,subject:'Bhakti Steps Leadership Report',
    text:'Hare Krishna! Your requested confidential leadership report is attached. Please handle member information responsibly.',
    attachments:[{filename:'leadership-report.xlsx',content:buffer}],
  });
  if(result.error)throw new ServiceUnavailableException('Report email was not accepted');
  return {success:true};
 }
 async report(id:string,day:unknown,days:unknown){
  const overview=await leadershipOverview(this.db,id,day,days);
  const book=new ExcelJS.Workbook();
  const summary=book.addWorksheet('Overview');
  summary.addRows([['Period',overview.fromDay,overview.toDay],['Active members',overview.memberCount],['Submitted records',overview.totals.submitted],['Rounds',overview.totals.rounds],['Combined reading minutes',overview.totals.readingMinutes],['Recorded hearing minutes',overview.totals.hearingMinutes],['Note','Missing records do not establish missed practice. Current active roster, not historical membership.']]);
  const members=book.addWorksheet('Members');
  members.addRow(['Member','Submitted days','Rounds','Reading minutes','Recorded hearing minutes']);
  overview.members.forEach(m=>members.addRow([m.fullName,m.submitted,m.rounds,m.readingMinutes,m.hearingMinutes]));
  const daily=book.addWorksheet('Daily trends');
  daily.addRow(['Date','Submitted records','Rounds','Reading minutes','Recorded hearing minutes']);
  overview.timeline.forEach(d=>daily.addRow([d.day,d.submitted,d.rounds,d.readingMinutes,d.hearingMinutes]));
  // Zoom scope is stricter than organisation-wide analytics; no notes or contact fields.
  const allowed=await careScope(this.db,id);
  const zoom=await this.db.leadershipZoomRecord.findMany({where:{memberId:{in:allowed},sessionDay:{gte:new Date(overview.fromDay+'T00:00:00Z'),lte:new Date(overview.toDay+'T00:00:00Z')}},include:{member:{select:selectMember}},orderBy:{sessionDay:'asc'}});
  const japa=book.addWorksheet('Reviewed Zoom Japa');
  japa.addRow(['Session date','Timezone','Member','Reported minutes']);
  zoom.forEach(r=>japa.addRow([r.sessionDay.toISOString().slice(0,10),r.timezone,r.member.fullName,r.minutes]));
  for(const sheet of book.worksheets){sheet.getRow(1).font={bold:true};sheet.views=[{state:'frozen',ySplit:1}];sheet.columns.forEach(c=>{c.width=25;});}
  return Buffer.from(await book.xlsx.writeBuffer());
 }
}
