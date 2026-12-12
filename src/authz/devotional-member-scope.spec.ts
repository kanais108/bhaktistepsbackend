import {UserRole} from '@prisma/client';
import {devotionalMemberIds} from './devotional-member-scope';
describe('Devotional member visibility',()=>{
 it('includes only the assigned members and direct devotees for a servant leader',async()=>{
  const db:any={user:{findMany:jest.fn().mockResolvedValue([{id:'direct'}])},programMember:{findMany:jest.fn().mockResolvedValue([{userId:'roster'}])}};
  expect(await devotionalMemberIds(db,{id:'leader',role:UserRole.SERVANT_LEADER})).toEqual(['leader','direct','roster']);
  expect(db.programMember.findMany.mock.calls[0][0].where.batch.leaderId.in).toEqual(['leader']);
  expect(db.user.findMany.mock.calls[0][0].where.role).toBe(UserRole.DEVOTEE);
 });
 it('preserves global Circle Leader and personal devotee visibility',async()=>{
  const db:any={};
  expect(await devotionalMemberIds(db,{id:'circle',role:UserRole.CIRCLE_LEADER})).toBeNull();
  expect(await devotionalMemberIds(db,{id:'devotee',role:UserRole.DEVOTEE})).toEqual(['devotee']);
 });
});
