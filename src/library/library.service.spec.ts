import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { LibraryService, dateKey, safeBookmark } from './library.service';
describe('Library and devotional tracking',()=>{
 it('rejects invalid dates and off-site bookmarks',()=>{
  expect(()=>dateKey('2026-02-30')).toThrow(BadRequestException);
  expect(()=>safeBookmark('https://evil.example/bg/','https://vedabase.io/en/library/bg/')).toThrow(BadRequestException);
  expect(()=>safeBookmark('https://vedabase.io/en/library/sb/','https://vedabase.io/en/library/bg/')).toThrow(BadRequestException);
  expect(safeBookmark('https://vedabase.io/en/library/bg/4/','https://vedabase.io/en/library/bg/')).toContain('/bg/4/');
 });
 it('uses authenticated ownership and idempotent daily totals',async()=>{
  const db:any={user:{findUnique:jest.fn().mockResolvedValue({id:'own',isActive:true})},libraryReading:{upsert:jest.fn().mockResolvedValue({minutes:20})}};
  const service=new LibraryService(db);
  await service.saveReading('own','bg',{entryDate:'2026-01-01',minutes:20,userId:'other'});
  await service.saveReading('own','bg',{entryDate:'2026-01-01',minutes:25});
  expect(db.libraryReading.upsert.mock.calls[0][0].where).toEqual(db.libraryReading.upsert.mock.calls[1][0].where);
  expect(db.libraryReading.upsert.mock.calls[0][0].create.userId).toBe('own');
  expect(db.libraryReading.upsert.mock.calls[1][0].update.minutes).toBe(25);
  db.user.findUnique.mockResolvedValue({isActive:false});
  await expect(service.saveReading('own','bg',{entryDate:'2026-01-01',minutes:20})).rejects.toBeInstanceOf(ForbiddenException);
 });
});
