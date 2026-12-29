import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { answersFrom, fieldsFrom } from './workspace-validation';
import { checklistPdf, checklistExcel } from './checklist-export';
import { WorkspaceService } from './workspace.service';
const sample=[{key:'q1',label:'Completed IDC?',section:'Course',type:'yesno'},{key:'q2',label:'Response',section:'Understanding',type:'multiline'}];
describe('Leadership workspace',()=>{
 it('does not default unanswered questions to yes or no',()=>{
  const f=fieldsFrom(sample);
  expect(answersFrom(f,{q1:'',q2:'Test'})).toEqual({q2:'Test'});
  expect(()=>answersFrom(f,{q1:'Maybe'})).toThrow(BadRequestException);
  expect(()=>answersFrom(f,{extra:'value'})).toThrow(BadRequestException);
  expect(()=>fieldsFrom([...sample,sample[0]])).toThrow(BadRequestException);
 });
 it('rejects initiation template access from every other role',async()=>{
  for(const role of ['DEVOTEE','SERVANT_LEADER','SECTOR_LEADER','SUPER_ADMIN']){
   const db:any={user:{findUnique:jest.fn().mockResolvedValue({id:'actor',role,isActive:true})},leadershipChecklistTemplate:{findMany:jest.fn()}};
   await expect(new WorkspaceService(db,{} as any).templates('actor','initiation')).rejects.toBeInstanceOf(ForbiddenException);
   expect(db.leadershipChecklistTemplate.findMany).not.toHaveBeenCalled();
  }
 });
 it('rejects initiation record reads and exports by non-circle role',async()=>{
  const id='11111111-1111-4111-8111-111111111111';
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({id,role:'SUPER_ADMIN',isActive:true})},leadershipChecklistTemplate:{findFirst:jest.fn().mockResolvedValue({id,kind:'initiation',items:sample})},leadershipChecklistRecord:{findUnique:jest.fn()}};
  const service=new WorkspaceService(db,{} as any);
  await expect(service.checklist(id,id,id)).rejects.toBeInstanceOf(ForbiddenException);
  await expect(service.exportChecklist(id,id,id,undefined,'xlsx')).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.leadershipChecklistRecord.findUnique).not.toHaveBeenCalled();
 });
 it('produces paginated PDF and XLSX bytes with unrecorded items',async()=>{
  const data={title:'Checklist',memberName:'Example',updatedAt:'2026-12-29T00:00:00Z',items:fieldsFrom(sample),answers:{q2:'Example (answer) with \\ characters'}};
  const pdf=checklistPdf(data).toString('ascii');
  expect(pdf.startsWith('%PDF-1.4')).toBe(true);expect(pdf).toContain('Not recorded');expect(pdf).toContain('xref');
  expect((await checklistExcel(data)).subarray(0,2).toString()).toBe('PK');
  expect(()=>checklistPdf({...data,answers:{q2:'कृष्ण'}})).toThrow(BadRequestException);
 });
 it('does not let a regular devotee access the directory or team meetings',async()=>{
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({role:'DEVOTEE',isActive:true})},leadershipTeamMeeting:{findMany:jest.fn()}};
  const service=new WorkspaceService(db,{} as any);
  await expect(service.directory('actor')).rejects.toBeInstanceOf(ForbiddenException);
  await expect(service.meetings('actor')).rejects.toBeInstanceOf(ForbiddenException);
 });
 it('rejects facilitator records outside their own active Bhakti Steps batch',async()=>{
  const id='11111111-1111-4111-8111-111111111111',batch='22222222-2222-4222-8222-222222222222';
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({id,role:'SERVANT_LEADER',isActive:true})},leadershipChecklistTemplate:{findFirst:jest.fn().mockResolvedValue({id,kind:'module',items:sample})},programBatch:{findFirst:jest.fn().mockResolvedValue(null)},leadershipChecklistRecord:{findUnique:jest.fn()}};
  await expect(new WorkspaceService(db,{} as any).checklist(id,id,id,batch)).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.programBatch.findFirst.mock.calls[0][0].where).toMatchObject({id:batch,leaderId:id,isActive:true,program:{isActive:true,name:{equals:'Bhakti Steps'}}});
  expect(db.leadershipChecklistRecord.findUnique).not.toHaveBeenCalled();
 });
 it('rejects an inactive facilitator before template access',async()=>{
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({role:'SERVANT_LEADER',isActive:false})},leadershipChecklistTemplate:{findMany:jest.fn()}};
  await expect(new WorkspaceService(db,{} as any).templates('actor','module')).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.leadershipChecklistTemplate.findMany).not.toHaveBeenCalled();
 });
 it('keeps already recorded Yes/No values when new items are appended',()=>{
  const old=fieldsFrom(sample),next=fieldsFrom([...old,{key:'q3',label:'New item',section:'Course',type:'yesno'}]);
  const saved=answersFrom(old,{q1:'Yes',q2:'Test'});
  expect(answersFrom(next,saved)).toEqual({q1:'Yes',q2:'Test'});
 });
 it('returns only groups connected to visible active members',async()=>{
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({role:'CIRCLE_LEADER',isActive:true}),findMany:jest.fn().mockResolvedValue([{id:'member',fullName:'Example',role:'DEVOTEE',email:'example@test.test',phone:null,groupMemberships:[{group:{id:'g1',name:'Group 1'}}],programMemberships:[{batch:{group:{id:'g2',name:'Group 2'}}},{batch:{group:{id:'g1',name:'Group 1'}}}]}])}};
  const result=await new WorkspaceService(db,{} as any).directory('actor');
  expect(result.members[0].groupIds).toEqual(['g1','g2']);
  expect(result.groups.map(x=>x.id)).toEqual(['g1','g2']);
  expect(db.user.findMany.mock.calls[0][0].where).toEqual({role:'DEVOTEE',isActive:true});
 });
});

describe('Module checklist leadership scope',()=>{
 const actorId='11111111-1111-4111-8111-111111111111';
 const treeId='22222222-2222-4222-8222-222222222222';
 const batchId='33333333-3333-4333-8333-333333333333';
 const memberId='44444444-4444-4444-8444-444444444444';
 const templateId='55555555-5555-4555-8555-555555555555';
 const t={id:templateId,title:'Module',kind:'module',items:sample,revision:1};
 const record={answers:{q1:'Yes'},itemsSnapshot:sample,revision:1,updatedAt:new Date('2026-12-29T00:00:00Z')};
 function fixture(role:string,options:{treeId?:string|null;batchAllowed?:boolean;memberAllowed?:boolean;active?:boolean}={}){
  const db:any={
   user:{findUnique:jest.fn().mockImplementation(async ({where})=>where.id===actorId?
    {id:actorId,role,isActive:options.active??true,treeId:options.treeId===undefined?treeId:options.treeId}:
    {id:memberId,fullName:'Example'})},
   programBatch:{findMany:jest.fn().mockResolvedValue([]),findFirst:jest.fn().mockResolvedValue(options.batchAllowed===false?null:{id:batchId})},
   programMember:{findFirst:jest.fn().mockResolvedValue(options.memberAllowed===false?null:{id:'membership'})},
   leadershipChecklistTemplate:{findFirst:jest.fn().mockResolvedValue(t),findMany:jest.fn().mockResolvedValue([t]),create:jest.fn(),updateMany:jest.fn()},
   leadershipChecklistRecord:{findUnique:jest.fn().mockResolvedValue(record),updateMany:jest.fn().mockResolvedValue({count:1}),create:jest.fn()},
  };
  return {db,service:new WorkspaceService(db,{} as any)};
 }
 const expectedBase={isActive:true,program:{isActive:true,name:{equals:'Bhakti Steps',mode:'insensitive'}}};
 it.each(['SERVANT_LEADER','SECTOR_LEADER','CIRCLE_LEADER'])('allows %s to list, read, edit and export the same scoped checklist',async role=>{
  const {db,service}=fixture(role);
  expect(await service.templates(actorId,'module')).toEqual([t]);
  await service.batches(actorId);
  const scope=db.programBatch.findMany.mock.calls[0][0].where;
  expect(scope).toMatchObject(expectedBase);
  expect(await service.checklist(actorId,templateId,memberId,batchId)).toMatchObject({recordRevision:1,answers:{q1:'Yes'}});
  await service.saveChecklist(actorId,templateId,memberId,{batchId,templateRevision:1,recordRevision:1,answers:{q1:'Yes',q2:'Reviewed'}});
  expect((await service.exportChecklist(actorId,templateId,memberId,batchId,'pdf')).subarray(0,5).toString()).toBe('%PDF-');
  expect((await service.exportChecklist(actorId,templateId,memberId,batchId,'xlsx')).subarray(0,2).toString()).toBe('PK');
  for(const [query] of db.programBatch.findFirst.mock.calls)expect(query.where).toEqual({...scope,id:batchId});
  expect(db.programMember.findFirst.mock.calls[0][0].where).toEqual({batchId,userId:memberId,isActive:true,user:{role:'DEVOTEE',isActive:true}});
  expect(db.leadershipChecklistRecord.updateMany).toHaveBeenCalledWith(expect.objectContaining({
   where:{templateId,memberId,scopeKey:batchId,revision:1},
   data:expect.objectContaining({updatedBy:actorId,answers:{q1:'Yes',q2:'Reviewed'},revision:{increment:1}}),
  }));
  expect(db.leadershipChecklistRecord.findUnique.mock.calls[0][0].where).toEqual({templateId_memberId_scopeKey:{templateId,memberId,scopeKey:batchId}});
 });
 it('keeps facilitator scope to own active batch',async()=>{
  const {db,service}=fixture('SERVANT_LEADER');await service.batches(actorId);
  expect(db.programBatch.findMany.mock.calls[0][0].where).toEqual({...expectedBase,leaderId:actorId});
 });
 it.each(['SECTOR_LEADER','CIRCLE_LEADER'])('restricts %s to explicit own assignments and active same-tree reporting chains',async role=>{
  const {db,service}=fixture(role);await service.batches(actorId);
  const where=db.programBatch.findMany.mock.calls[0][0].where;
  const direct={leader:{is:{isActive:true,treeId,reportsToUserId:actorId,role:{in:role==='CIRCLE_LEADER'?['SECTOR_LEADER','SERVANT_LEADER']:['SERVANT_LEADER']}}}};
  const supervised:any[]=[direct];
  if(role==='CIRCLE_LEADER')supervised.push({leader:{is:{isActive:true,treeId,role:'SERVANT_LEADER',reportsTo:{is:{isActive:true,treeId,role:'SECTOR_LEADER',reportsToUserId:actorId}}}}});
  expect(where).toEqual({...expectedBase,OR:[{leaderId:actorId},{AND:[{OR:[{treeId},{treeId:null}]},{OR:supervised}]}]});
 });
 it.each(['SECTOR_LEADER','CIRCLE_LEADER'])('does not widen scope when %s has no assigned tree',async role=>{
  const {db,service}=fixture(role,{treeId:null});await service.batches(actorId);
  expect(db.programBatch.findMany.mock.calls[0][0].where).toEqual({...expectedBase,leaderId:actorId});
 });
 it.each(['SERVANT_LEADER','SECTOR_LEADER','CIRCLE_LEADER'])('denies %s out-of-scope reads, saves and exports before accessing records',async role=>{
  for(const options of [{batchAllowed:false},{memberAllowed:false}]){
   const {db,service}=fixture(role,options);
   await expect(service.checklist(actorId,templateId,memberId,batchId)).rejects.toBeInstanceOf(ForbiddenException);
   await expect(service.saveChecklist(actorId,templateId,memberId,{batchId,templateRevision:1,recordRevision:1,answers:{q1:'Yes'}})).rejects.toBeInstanceOf(ForbiddenException);
   await expect(service.exportChecklist(actorId,templateId,memberId,batchId,'xlsx')).rejects.toBeInstanceOf(ForbiddenException);
   expect(db.leadershipChecklistRecord.findUnique).not.toHaveBeenCalled();
   expect(db.leadershipChecklistRecord.updateMany).not.toHaveBeenCalled();
  }
 });
 it.each(['DEVOTEE','SUPER_ADMIN'])('does not give %s module completion access',async role=>{
  const {db,service}=fixture(role);
  await expect(service.batches(actorId)).rejects.toBeInstanceOf(ForbiddenException);
  await expect(service.checklist(actorId,templateId,memberId,batchId)).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.programBatch.findMany).not.toHaveBeenCalled();
  expect(db.leadershipChecklistRecord.findUnique).not.toHaveBeenCalled();
 });
 it.each(['SERVANT_LEADER','SECTOR_LEADER','CIRCLE_LEADER'])('does not give %s module template management access',async role=>{
  const {db,service}=fixture(role);
  await expect(service.createTemplate(actorId,{title:'New',items:sample})).rejects.toBeInstanceOf(ForbiddenException);
  await expect(service.appendItems(actorId,templateId,{templateRevision:1,items:sample})).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.leadershipChecklistTemplate.create).not.toHaveBeenCalled();
  expect(db.leadershipChecklistTemplate.updateMany).not.toHaveBeenCalled();
 });
 it.each(['SERVANT_LEADER','SECTOR_LEADER','CIRCLE_LEADER'])('rejects inactive %s from batch access',async role=>{
  const {db,service}=fixture(role,{active:false});
  await expect(service.batches(actorId)).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.programBatch.findMany).not.toHaveBeenCalled();
 });
});
