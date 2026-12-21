import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SadhanaService } from './sadhana.service';
describe('Enhanced Sadhana',()=>{
 beforeAll(()=>{process.env.RESEND_API_KEY='re_test_local_only';});
 const base={userId:'own',entryDate:'2026-01-01',japaRounds:16};
 function setup(){
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({id:'own',isActive:true})},sadhana:{create:jest.fn().mockResolvedValue({id:'entry'}),update:jest.fn(),findUnique:jest.fn().mockResolvedValue({id:'entry',userId:'own',entryDate:new Date('2026-01-01'),japaRounds:16,japaBefore6:4,japaBy10:12})}};
  return {db,service:new SadhanaService(db)};
 }
 it('rejects noncumulative or excessive checkpoints',async()=>{
  const {service,db}=setup();
  await expect(service.create({...base,japaBefore6:10,japaBy10:5})).rejects.toBeInstanceOf(BadRequestException);
  await expect(service.create({...base,japaBy10:17})).rejects.toBeInstanceOf(BadRequestException);
  expect(db.sadhana.create).not.toHaveBeenCalled();
 });
 it('leaves new optional fields undefined for legacy clients',async()=>{
  const {service,db}=setup();await service.create(base);
  expect(db.sadhana.create.mock.calls[0][0].data.japaBefore6).toBeUndefined();
 });
 it('rejects changing a different user or date',async()=>{
  const {service,db}=setup();
  await expect(service.update('entry',{...base,userId:'other'})).rejects.toBeInstanceOf(NotFoundException);
  await expect(service.update('entry',{...base,entryDate:'2026-01-02'})).rejects.toBeInstanceOf(BadRequestException);
  expect(db.sadhana.update).not.toHaveBeenCalled();
 });
 it.each([
  ['05:00', '22:30'],
  ['00:00', '23:59'],
  ['12:05', '13:09'],
 ])('accepts clock picker values %s and %s on create and update',async(wokeUpAt,sleptAt)=>{
  const {service,db}=setup();
  await service.create({...base,wokeUpAt,sleptAt});
  expect(db.sadhana.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({wokeUpAt,sleptAt})}));
  await service.update('entry',{...base,wokeUpAt,sleptAt});
  expect(db.sadhana.update).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({wokeUpAt,sleptAt})}));
 });
 it('allows both optional clock fields to be absent or explicitly cleared',async()=>{
  const {service,db}=setup();
  await service.create(base);
  await service.update('entry',{...base,wokeUpAt:null as any,sleptAt:null as any});
  expect(db.sadhana.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({wokeUpAt:null,sleptAt:null})}));
  expect(db.sadhana.update).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({wokeUpAt:null,sleptAt:null})}));
 });
 it.each(['24:00','06:60','5:00','05:0','05:00:00','5:00 AM','05:00\n',''])('rejects invalid time %j for each field with its label',async(time)=>{
  const {service,db}=setup();
  await expect(service.create({...base,wokeUpAt:time})).rejects.toThrow('Wake-up time: use HH:mm time (24-hour format)');
  await expect(service.update('entry',{...base,sleptAt:time})).rejects.toThrow('Sleep time: use HH:mm time (24-hour format)');
  expect(db.sadhana.create).not.toHaveBeenCalled();
  expect(db.sadhana.update).not.toHaveBeenCalled();
 });
});
