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
});
