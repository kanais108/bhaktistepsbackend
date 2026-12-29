import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { randomUUID, createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { devotionalMemberIds } from '../authz/devotional-member-scope';
import { activeActor, careScope, checkedRecipients, uuid } from './leadership-access';
import { dateKey } from '../library/library.service';
import { answersFrom, boundedText, dateTime, fieldsFrom, revision } from './workspace-validation';
import { checklistExcel, checklistPdf } from './checklist-export';
import { LeadershipService } from './leadership.service';

const leaderRoles:UserRole[]=['SERVANT_LEADER','SECTOR_LEADER','CIRCLE_LEADER','SUPER_ADMIN'];
const teamRoles:UserRole[]=['SERVANT_LEADER','SECTOR_LEADER','CIRCLE_LEADER'];
const nameFields={id:true,fullName:true};
const steps={isActive:true,name:{equals:'Bhakti Steps',mode:'insensitive' as const}};
@Injectable()
export class WorkspaceService {
 constructor(private readonly db:PrismaService,private readonly leadership:LeadershipService){}
 private async leader(id:string){
  const actor=await activeActor(this.db,id);
  if(!leaderRoles.includes(actor.role))throw new ForbiddenException('Leadership access required');
  return actor;
 }
 private async circle(id:string){
  const actor=await activeActor(this.db,id);
  if(actor.role!=='CIRCLE_LEADER')throw new ForbiddenException('Circle Leader only');
  return actor;
 }
 // Checklist completion is deliberately narrower than global Circle Leader read access.
 // Share the exact same scope between batch discovery and all record operations.
 private async moduleBatchScope(id:string):Promise<Prisma.ProgramBatchWhereInput>{
  const actor=await this.leader(id);
  if(!teamRoles.includes(actor.role))throw new ForbiddenException('Facilitator, Sector or Circle Leader required');
  const base:Prisma.ProgramBatchWhereInput={isActive:true,program:steps};
  if(actor.role==='SERVANT_LEADER'||!actor.treeId)return {...base,leaderId:id};
  const direct:Prisma.UserWhereInput={
   isActive:true,treeId:actor.treeId,reportsToUserId:id,
   role:{in:actor.role==='CIRCLE_LEADER'?['SECTOR_LEADER','SERVANT_LEADER']:['SERVANT_LEADER']},
  };
  const branches:Prisma.ProgramBatchWhereInput[]=[{leaderId:id},{leader:{is:direct}}];
  if(actor.role==='CIRCLE_LEADER'){
   branches.push({leader:{is:{isActive:true,treeId:actor.treeId,role:'SERVANT_LEADER',
    reportsTo:{is:{isActive:true,treeId:actor.treeId,role:'SECTOR_LEADER',reportsToUserId:id}},
   }}});
  }
  // Own assignments are explicit; supervised assignments must not have a conflicting batch tree.
  return {...base,OR:[branches[0],{AND:[{OR:[{treeId:actor.treeId},{treeId:null}]},{OR:branches.slice(1)}]}]};
 }
 private async authorisedModuleBatch(id:string,batchId:string){
  if(!uuid(batchId))throw new BadRequestException('Select a Bhakti Steps batch');
  const where=await this.moduleBatchScope(id);
  const batch=await this.db.programBatch.findFirst({where:{...where,id:batchId},select:{id:true}});
  if(!batch)throw new ForbiddenException('Batch is outside your assigned leadership scope');
  return batch;
 }
 async directory(id:string){
  const actor=await this.leader(id),scope=await devotionalMemberIds(this.db,actor);
  const users=await this.db.user.findMany({where:{role:'DEVOTEE',isActive:true,...(scope===null?{}:{id:{in:scope}})},
   select:{id:true,fullName:true,email:true,phone:true,role:true,
    groupMemberships:{where:{group:{isActive:true,groupType:'bhakti_steps'}},select:{group:{select:nameFieldsForGroup}}},
    programMemberships:{where:{isActive:true,batch:{isActive:true,program:steps,group:{isActive:true,groupType:'bhakti_steps'}}},select:{batch:{select:{group:{select:nameFieldsForGroup}}}}},
   },orderBy:{fullName:'asc'}});
  const groups=new Map<string,{id:string;name:string}>();
  const members=users.map(u=>{
   const {groupMemberships,programMemberships,...member}=u;
   const assigned=new Set<string>();
   for(const group of [...groupMemberships.map(x=>x.group),...programMemberships.map(x=>x.batch.group)])if(group){groups.set(group.id,group);assigned.add(group.id);}
   return {...member,groupIds:[...assigned]};
  });
  return {members,groups:[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name))};
 }
 async batches(id:string){
  const where=await this.moduleBatchScope(id);
  return this.db.programBatch.findMany({where,select:{id:true,name:true,leader:{select:nameFields},group:{select:nameFieldsForGroup},members:{where:{isActive:true,user:{isActive:true,role:'DEVOTEE'}},select:{user:{select:nameFields}}}},orderBy:[{name:'asc'},{id:'asc'}]});
 }
 async initiationMembers(id:string){
  await this.circle(id);const allowed=await careScope(this.db,id);
  return this.db.user.findMany({where:{id:{in:allowed},role:'DEVOTEE',isActive:true},select:nameFields,orderBy:{fullName:'asc'}});
 }
 async templates(id:string,kind:string){
  if(kind==='initiation')await this.circle(id);
  else if(kind==='module'){
   await this.leader(id);
  }else throw new BadRequestException('Invalid checklist type');
  return this.db.leadershipChecklistTemplate.findMany({where:{kind,isActive:true},select:{id:true,title:true,revision:true,items:true},orderBy:{title:'asc'}});
 }
 async createTemplate(id:string,body:any){
  const actor=await this.leader(id);if(actor.role!=='SUPER_ADMIN')throw new ForbiddenException('Template administrator only');
  const items=fieldsFrom(body?.items?.map?.((item:any)=>({...item,key:'i'+randomUUID().replace(/-/g,'')})));
  return this.db.leadershipChecklistTemplate.create({data:{kind:'module',title:boundedText(body?.title,150),items:items as unknown as Prisma.InputJsonValue}});
 }
 async appendItems(id:string,templateId:string,body:any){
  const actor=await this.leader(id);if(actor.role!=='SUPER_ADMIN')throw new ForbiddenException('Template administrator only');
  if(!uuid(templateId))throw new BadRequestException('Invalid template');
  const t=await this.db.leadershipChecklistTemplate.findFirst({where:{id:templateId,kind:'module',isActive:true}});
  if(!t)throw new NotFoundException('Module template not found');
  if(revision(body?.templateRevision)!==t.revision)throw new ConflictException('Template changed. Refresh.');
  const items=fieldsFrom([...fieldsFrom(t.items),...fieldsFrom(body?.items?.map?.((item:any)=>({...item,key:'i'+randomUUID().replace(/-/g,'')})))]);
  const result=await this.db.leadershipChecklistTemplate.updateMany({where:{id:t.id,revision:t.revision},data:{items:items as unknown as Prisma.InputJsonValue,revision:{increment:1}}});
  if(!result.count)throw new ConflictException('Template changed. Refresh.');
  return {success:true};
 }
 private async checklistContext(id:string,templateId:string,memberId:string,batchId?:string){
  await this.leader(id);
  if(!uuid(templateId)||!uuid(memberId))throw new BadRequestException('Choose a template and member');
  const t=await this.db.leadershipChecklistTemplate.findFirst({where:{id:templateId,isActive:true}});
  if(!t)throw new NotFoundException('Template not available');
  let scopeKey='initiation';
  if(t.kind==='initiation'){await this.circle(id);checkedRecipients([memberId],await careScope(this.db,id));}
  else if(t.kind==='module'){
   if(!batchId)throw new BadRequestException('Choose a batch');
   await this.authorisedModuleBatch(id,batchId);
   const member=await this.db.programMember.findFirst({where:{batchId,userId:memberId,isActive:true,user:{role:'DEVOTEE',isActive:true}},select:{id:true}});
   if(!member)throw new ForbiddenException('Member is not assigned to this batch');
   scopeKey=batchId;
  }else throw new ForbiddenException('Checklist access denied');
  const member=await this.db.user.findUnique({where:{id:memberId},select:nameFields});
  if(!member)throw new NotFoundException('Member not found');
  return {t,member,scopeKey,items:fieldsFrom(t.items),key:{templateId_memberId_scopeKey:{templateId,memberId,scopeKey}}};
 }
 async checklist(id:string,templateId:string,memberId:string,batchId?:string){
  const c=await this.checklistContext(id,templateId,memberId,batchId);
  const record=await this.db.leadershipChecklistRecord.findUnique({where:c.key});
  return {title:c.t.title,member:c.member,items:c.items,templateRevision:c.t.revision,recordRevision:record?.revision??0,answers:record?.answers??{},updatedAt:record?.updatedAt??null};
 }
 async saveChecklist(id:string,templateId:string,memberId:string,body:any){
  const c=await this.checklistContext(id,templateId,memberId,body?.batchId);
  if(revision(body?.templateRevision)!==c.t.revision)throw new ConflictException('Template changed. Reload before saving.');
  const expected=revision(body?.recordRevision),answers=answersFrom(c.items,body?.answers);
  const data={answers:answers as Prisma.InputJsonValue,itemsSnapshot:c.items as unknown as Prisma.InputJsonValue,templateRevision:c.t.revision,updatedBy:id};
  if(expected===0){
   try{await this.db.leadershipChecklistRecord.create({data:{templateId,memberId,scopeKey:c.scopeKey,...data}});}
   catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new ConflictException('Checklist was saved elsewhere. Reload.');throw e;}
  }else{
   const r=await this.db.leadershipChecklistRecord.updateMany({where:{templateId,memberId,scopeKey:c.scopeKey,revision:expected},data:{...data,revision:{increment:1}}});
   if(!r.count)throw new ConflictException('Checklist changed. Reload before saving.');
  }
  return this.checklist(id,templateId,memberId,body?.batchId);
 }
 async exportChecklist(id:string,templateId:string,memberId:string,batchId:string|undefined,format:string){
  const c=await this.checklistContext(id,templateId,memberId,batchId);
  const saved=await this.db.leadershipChecklistRecord.findUnique({where:c.key});
  if(!saved)throw new BadRequestException('Save the checklist before exporting');
  const items=fieldsFrom(saved.itemsSnapshot),answers=answersFrom(items,saved.answers);
  const data={title:c.t.title,memberName:c.member.fullName,updatedAt:saved.updatedAt.toISOString(),items,answers};
  if(format==='xlsx')return checklistExcel(data);
  if(format==='pdf')return checklistPdf(data);
  throw new BadRequestException('Choose PDF or Excel');
 }
 private async teamScope(id:string){
  const actor=await activeActor(this.db,id);if(!teamRoles.includes(actor.role))throw new ForbiddenException('Team meeting organiser must be a facilitator, Sector or Circle Leader');
  const allowed=new Set(await careScope(this.db,id));
  if(actor.role!=='SERVANT_LEADER'&&actor.treeId){
   const direct=await this.db.user.findMany({where:{reportsToUserId:id,treeId:actor.treeId,isActive:true,role:{in:actor.role==='CIRCLE_LEADER'?['SECTOR_LEADER','SERVANT_LEADER']:['SERVANT_LEADER']}},select:{id:true}});
   direct.forEach(u=>allowed.add(u.id));
   if(actor.role==='CIRCLE_LEADER'&&direct.length){
    const children=await this.db.user.findMany({where:{reportsToUserId:{in:direct.map(u=>u.id)},treeId:actor.treeId,isActive:true,role:'SERVANT_LEADER'},select:{id:true}});
    children.forEach(u=>allowed.add(u.id));
   }
  }
  allowed.delete(id);return [...allowed];
 }
 async team(id:string){
  const allowed=await this.teamScope(id);
  return this.db.user.findMany({where:{id:{in:allowed},isActive:true},select:{...nameFields,role:true},orderBy:{fullName:'asc'}});
 }
 async meetings(id:string){
  const actor=await activeActor(this.db,id);
  if(!teamRoles.includes(actor.role))throw new ForbiddenException('Team meetings are for leadership');
  const rows=await this.db.leadershipTeamMeeting.findMany({where:{OR:[{ownerId:id},{attendees:{some:{userId:id}}}]},include:{owner:{select:nameFields},attendees:{include:{user:{select:nameFields}}}},orderBy:{scheduledAt:'desc'},take:100});
  // Recheck current organiser scope; former participants cannot read meetings.
  const scopes=new Map<string,string[]>();
  for(const row of rows)if(row.ownerId!==id&&!scopes.has(row.ownerId)){
   try{scopes.set(row.ownerId,await this.teamScope(row.ownerId));}catch{scopes.set(row.ownerId,[]);}
  }
  const ownScope=await this.teamScope(id);
  return rows.filter(r=>r.ownerId===id||scopes.get(r.ownerId)?.includes(id)).map(r=>{
   const scope=r.ownerId===id?ownScope:scopes.get(r.ownerId)??[];
   return {...r,canEdit:r.ownerId===id,attendees:r.attendees.filter(a=>scope.includes(a.userId)),
    // Minutes/actions are organiser-only, to keep private care discussions out of invitations.
    minutes:r.ownerId===id?r.minutes:null,actions:r.ownerId===id?r.actions:null};
  });
 }
 async createMeeting(id:string,body:any){
  const allowed=await this.teamScope(id),ids=checkedRecipients(body?.memberIds,allowed,100);
  const scheduledAt=dateTime(body?.scheduledAt);
  if(scheduledAt.getTime()<Date.now()-60000||scheduledAt.getTime()>Date.now()+366*86400000)throw new BadRequestException('Choose a future meeting within one year');
  return this.db.leadershipTeamMeeting.create({data:{ownerId:id,title:boundedText(body?.title,150),scheduledAt,agenda:boundedText(body?.agenda??'',2000,true),attendees:{create:ids.map(userId=>({userId}))}}});
 }
 async updateMeeting(id:string,meetingId:string,body:any){
  const allowed=await this.teamScope(id);if(!uuid(meetingId))throw new BadRequestException('Invalid meeting');
  const row=await this.db.leadershipTeamMeeting.findFirst({where:{id:meetingId,ownerId:id},include:{attendees:{select:{userId:true}}}});
  if(!row)throw new NotFoundException('Meeting not found');
  if(!['scheduled','completed','cancelled'].includes(body?.status))throw new BadRequestException('Choose meeting status');
  const attendance=body?.attendance??{};
  if(!attendance||typeof attendance!=='object'||Array.isArray(attendance))throw new BadRequestException('Invalid attendance');
  const ids=new Set(row.attendees.map(x=>x.userId));
  const entries=Object.entries(attendance);
  if(entries.some(([key,value])=>!ids.has(key)||!allowed.includes(key)||!['present','absent','excused'].includes(value as string)))throw new ForbiddenException('Participant is not in your assigned team');
  return this.db.$transaction(async tx=>{
   await tx.leadershipTeamMeeting.update({where:{id:meetingId},data:{status:body.status,minutes:boundedText(body?.minutes??'',4000,true),actions:boundedText(body?.actions??'',4000,true)}});
   for(const [userId,value] of entries)await tx.leadershipTeamAttendee.update({where:{meetingId_userId:{meetingId,userId}},data:{attendance:value as string}});
   return {success:true};
  });
 }
 async pendingSadhana(id:string,day:unknown,groupId?:string){
  await this.leader(id);
  const date=dateKey(day);
  const now=Date.now();
  const earliest=new Date(now-14*3600000).toISOString().slice(0,10),latest=new Date(now+14*3600000).toISOString().slice(0,10);
  const key=date.toISOString().slice(0,10);
  if(key<earliest||key>latest)throw new BadRequestException('Choose today’s civil date');
  const allowed=await careScope(this.db,id);
  if(groupId&&!uuid(groupId))throw new BadRequestException('Invalid group');
  const users=await this.db.user.findMany({where:{id:{in:allowed},isActive:true,role:'DEVOTEE',
   sadhanaEntries:{none:{entryDate:date}},
   ...(groupId?{OR:[{groupMemberships:{some:{groupId,group:{isActive:true,groupType:'bhakti_steps'}}}},{programMemberships:{some:{isActive:true,batch:{isActive:true,groupId,program:steps,group:{isActive:true,groupType:'bhakti_steps'}}}}}]}:{})},select:nameFields,orderBy:{fullName:'asc'}});
  return users;
 }
 async remindSadhana(id:string,body:any){
  const pending=await this.pendingSadhana(id,body?.day,body?.groupId);
  if(!Array.isArray(body?.memberIds)||body.memberIds.length<1||body.memberIds.length>200||!body.memberIds.every(uuid))throw new BadRequestException('Choose members to remind');
  // Recheck current assignment and current submitted state at send time.
  checkedRecipients(body.memberIds,await careScope(this.db,id));
  const eligible=new Set(pending.map(u=>u.id)),ids=(body.memberIds as string[]).filter(u=>eligible.has(u));
  if(!ids.length)return {recipients:0,pushStatus:'nothing_pending'};
  // One confirmed reminder action per leader/civil day. Existing announce is idempotent.
  const requestId=createHash('sha256').update('sadhana-reminder:'+id+':'+body.day).digest('hex').slice(0,32);
  return this.leadership.announce(id,{memberIds:ids,title:'Sadhana reminder',body:'Hare Krishna! Please record your daily Sadhana sheet when convenient.',requestId,push:true});
 }
}
const nameFieldsForGroup={id:true,name:true};
