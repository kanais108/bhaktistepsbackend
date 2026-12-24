import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
describe('Legacy notification broadcast authorization',()=>{
 const req:any={user:{userId:'actor',role:'SUPER_ADMIN'}};
 function controller(role:string,isActive=true){
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({role,isActive})}};
  const service:any={send:jest.fn().mockResolvedValue({success:true})};
  return {ctrl:new NotificationsController(service,db),service};
 }
 it.each(['DEVOTEE','SERVANT_LEADER','SECTOR_LEADER','CIRCLE_LEADER'])('rejects %s even with stale admin token claim',async role=>{
  const {ctrl,service}=controller(role);
  await expect(ctrl.sendNotification(req,{title:'Test',body:'Test',audience:'all'})).rejects.toBeInstanceOf(ForbiddenException);
  expect(service.send).not.toHaveBeenCalled();
 });
 it('rejects inactive admin and malformed audiences before calling push',async()=>{
  const inactive=controller('SUPER_ADMIN',false);
  await expect(inactive.ctrl.sendNotification(req,{title:'Test',body:'Test',audience:'all'})).rejects.toBeInstanceOf(ForbiddenException);
  const {ctrl,service}=controller('SUPER_ADMIN');
  for(const audience of [undefined,'role','group','unknown']){
   await expect(ctrl.sendNotification(req,{title:'Test',body:'Test',audience})).rejects.toBeInstanceOf(BadRequestException);
  }
  expect(service.send).not.toHaveBeenCalled();
 });
 it('allows an explicit valid admin audience',async()=>{
  const {ctrl,service}=controller('SUPER_ADMIN');
  await ctrl.sendNotification(req,{title:'Test',body:'Test',audience:'role',role:'DEVOTEE'});
  expect(service.send).toHaveBeenCalledWith(expect.objectContaining({audience:'role',role:'DEVOTEE'}));
 });
});
