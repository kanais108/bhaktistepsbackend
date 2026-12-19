import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { LibraryService, dateKey, safeBookmark } from './library.service';
describe('Library and devotional tracking',()=>{
 it('rejects invalid dates and off-site bookmarks',()=>{
  expect(()=>dateKey('2026-02-30')).toThrow(BadRequestException);
  expect(()=>safeBookmark('https://evil.example/bg/','https://vedabase.io/en/library/bg/')).toThrow(BadRequestException);
  expect(()=>safeBookmark('https://vedabase.io/en/library/sb/','https://vedabase.io/en/library/bg/')).toThrow(BadRequestException);
  expect(safeBookmark('https://vedabase.io/en/library/bg/4/','https://vedabase.io/en/library/bg/')).toContain('/bg/4/');
 });
 it('saves progress and daily minutes in one transaction',async()=>{
  const tx:any={$queryRaw:jest.fn().mockResolvedValue([{n:0}]),libraryProgress:{upsert:jest.fn().mockResolvedValue({status:'READING'})},libraryReading:{upsert:jest.fn().mockResolvedValue({minutes:25})}};
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({id:'own',isActive:true})},$transaction:jest.fn().mockImplementation(fn=>fn(tx))};
  const service=new LibraryService(db);
  await service.saveEntry('own','bg',{status:'READING',position:'Chapter 4',completedUnits:3,entryDate:'2026-01-01',minutes:25,userId:'other'});
  expect(tx.libraryProgress.upsert.mock.calls[0][0].create.userId).toBe('own');
  expect(tx.libraryReading.upsert.mock.calls[0][0].create.userId).toBe('own');
  expect(db.$transaction).toHaveBeenCalledTimes(1);
  await expect(service.saveEntry('own','bg',{status:'READING',entryDate:'2026-01-01',minutes:-1})).rejects.toBeInstanceOf(BadRequestException);
  expect(db.$transaction).toHaveBeenCalledTimes(1);
 });
 it('uses authenticated ownership and idempotent daily totals',async()=>{
  const tx:any={$queryRaw:jest.fn().mockResolvedValue([{n:0}]),libraryReading:{upsert:jest.fn().mockResolvedValue({minutes:20})}};
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({id:'own',isActive:true})},$transaction:jest.fn().mockImplementation(fn=>fn(tx))};
  const service=new LibraryService(db);
  await service.saveReading('own','bg',{entryDate:'2026-01-01',minutes:20,userId:'other'});
  await service.saveReading('own','bg',{entryDate:'2026-01-01',minutes:25});
  expect(tx.libraryReading.upsert.mock.calls[0][0].where).toEqual(tx.libraryReading.upsert.mock.calls[1][0].where);
  expect(tx.libraryReading.upsert.mock.calls[0][0].create.userId).toBe('own');
  expect(tx.libraryReading.upsert.mock.calls[1][0].update.minutes).toBe(25);
  expect(db.$transaction).toHaveBeenCalledTimes(2);
  tx.$queryRaw.mockResolvedValue([{n:10}]);
  await service.saveReading('own','bg',{entryDate:'2026-01-01',minutes:15,physicalOnly:true});
  expect(tx.libraryReading.upsert.mock.calls[2][0].update.minutes).toBe(25);
  db.user.findUnique.mockResolvedValue({isActive:false});
  await expect(service.saveReading('own','bg',{entryDate:'2026-01-01',minutes:20})).rejects.toBeInstanceOf(ForbiddenException);
 });
});
