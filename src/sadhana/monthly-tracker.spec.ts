import * as ExcelJS from 'exceljs';
import {appendMonthlyTracker} from './monthly-tracker';
describe('Monthly mentor tracker',()=>{
 it('leaves unknown fields blank and includes reading-only dates',()=>{
  const wb=new ExcelJS.Workbook();
  appendMonthlyTracker(wb,[{userId:'u',entryDate:new Date('2026-12-01'),japaRounds:16,japaBefore6:null,japaBy10:12,readingMinutes:10,serviceMinutes:0,user:{fullName:'Test'}} as any],
   [{userId:'u',entryDate:new Date('2026-12-01'),minutes:25,user:{fullName:'Test'}},{userId:'u',entryDate:new Date('2026-12-02'),minutes:15,user:{fullName:'Test'}}],new Date('2026-12-01'),new Date('2026-12-31'));
  const sheet=wb.getWorksheet('Monthly Progress Tracker')!;
  const all=sheet.getRows(1,sheet.rowCount)!;
  const reading=all.find(r=>String(r.getCell(1).value).includes('Reading minutes'))!;
  expect(reading.getCell(2).value).toBe(50);expect(reading.getCell(3).value).toBe(35);expect(reading.getCell(4).value).toBe(15);
  const early=all.find(r=>String(r.getCell(1).value).includes('before 6 AM'))!;
  expect(early.getCell(3).value).toBe('');
 });
});
