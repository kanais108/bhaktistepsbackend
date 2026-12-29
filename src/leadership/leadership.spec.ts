import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { checkedRecipients, careScope } from './leadership-access';
import { checkedMapping, verifyZoomExport } from './zoom-export';
import { LeadershipService } from './leadership.service';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const secret='test-only-secret-1234567890-abcdefgh';
function signed(report:any){const payload=Buffer.from(JSON.stringify(report)).toString('base64url');return {payload,signature:createHmac('sha256',secret).update(payload).digest('hex')};}
const report={version:1,reportId:'a'.repeat(24),day:'2026-12-24',timezone:'Europe/London',participants:[{name:'Test',minutes:60}]};
describe('Leadership operations',()=>{
 it('rejects out-of-scope, duplicate and empty recipients',()=>{
  expect(()=>checkedRecipients([b],[a])).toThrow(ForbiddenException);
  expect(()=>checkedRecipients([a,a],[a])).toThrow(BadRequestException);
  expect(()=>checkedRecipients([],[a])).toThrow(BadRequestException);
  expect(checkedRecipients([a],[a])).toEqual([a]);
 });
 it('rejects a devotee before looking up any roster',async()=>{
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({id:a,role:'DEVOTEE',isActive:true}),findMany:jest.fn()}};
  await expect(careScope(db,a)).rejects.toBeInstanceOf(ForbiddenException);
  expect(db.user.findMany).not.toHaveBeenCalled();
 });
 it('does not promote broad circle read permission into write permission',async()=>{
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({id:a,role:'CIRCLE_LEADER',isActive:true,treeId:null}),findMany:jest.fn().mockResolvedValue([])},programMember:{findMany:jest.fn().mockResolvedValue([])}};
  expect(await careScope(db,a)).toEqual([]);
  expect(db.user.findMany.mock.calls[0][0].where.reportsToUserId.in).toEqual([a]);
 });
 it('verifies signed report data, rejects tampering and missing configuration',()=>{
  expect(verifyZoomExport(signed(report),secret).participants[0].minutes).toBe(60);
  expect(()=>verifyZoomExport({...signed(report),signature:'0'.repeat(64)},secret)).toThrow(BadRequestException);
  expect(()=>verifyZoomExport(signed(report),'')).toThrow(ServiceUnavailableException);
  expect(()=>verifyZoomExport(signed({...report,participants:[{name:'x',minutes:1441}]}),secret)).toThrow(BadRequestException);
 });
 it('requires explicit unique participant matches',()=>{
  expect(checkedMapping([{index:0,memberId:a}],1)).toEqual([{index:0,memberId:a}]);
  expect(()=>checkedMapping([{index:0,memberId:a},{index:0,memberId:b}],1)).toThrow(BadRequestException);
  expect(()=>checkedMapping([{index:2,memberId:a}],1)).toThrow(BadRequestException);
 });
 it('never modifies another member inbox',async()=>{
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({id:a,isActive:true})},leadershipInboxItem:{updateMany:jest.fn().mockResolvedValue({count:1})}};
  await new LeadershipService(db).read(a,b);
  expect(db.leadershipInboxItem.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:{userId:a,announcementId:b,readAt:null}}));
 });
 it('creates a durable scoped in-app message without contacting push when not requested',async()=>{
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({id:a,role:'SUPER_ADMIN',isActive:true}),findMany:jest.fn().mockResolvedValue([{id:b}])},leadershipAnnouncement:{create:jest.fn().mockResolvedValue({id:a}),update:jest.fn().mockResolvedValue({})},deviceToken:{findMany:jest.fn()}};
  const result=await new LeadershipService(db).announce(a,{memberIds:[b],title:'Programme',body:'Welcome',requestId:'a'.repeat(32),push:false});
  expect(result.recipients).toBe(1);
  expect(result.pushStatus).toBe('not_requested');
  expect(db.leadershipAnnouncement.create.mock.calls[0][0].data.recipients.create).toEqual([{userId:b}]);
  expect(db.deviceToken.findMany).not.toHaveBeenCalled();
 });
});
