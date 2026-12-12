import * as ExcelJS from 'exceljs';
import { Sadhana } from '@prisma/client';

type Entry=Sadhana & {totalReadingMinutes:number;user:{fullName:string}};
type Reading={userId:string;entryDate:Date;minutes:number;user:{fullName:string}};
type Cell=string|number;
type Day={entry?:Entry;reading:number};
const dayKey=(d:Date)=>d.toISOString().slice(0,10);
const yes=(v:boolean|null|undefined):Cell=>v==null?'':v?'Yes':'No';
const number=(v:number|null|undefined):Cell=>v??'';
const fields:{label:string;value:(day:Day)=>Cell}[]=[
 {label:'Daily — Total Japa rounds',value:d=>number(d.entry?.japaRounds)},
 {label:'Daily — Rounds before 6 AM (optional)',value:d=>number(d.entry?.japaBefore6)},
 {label:'Daily — Rounds by 10 AM (optional)',value:d=>number(d.entry?.japaBy10)},
 {label:'Daily — Reading minutes (manual + library)',value:d=>d.entry?d.entry.readingMinutes+d.reading:d.reading>0?d.reading:''},
 {label:'Daily — Hearing Srila Prabhupada (min)',value:d=>number(d.entry?.hearingPrabhupadaMinutes)},
 {label:'Daily — Hearing Guru / prospective Guru (min)',value:d=>number(d.entry?.hearingGuruMinutes)},
 {label:'Daily — Hearing other ISKCON speakers (min)',value:d=>number(d.entry?.hearingOtherMinutes)},
 {label:'Daily — Rising before 6:30 AM (optional)',value:d=>{const t=d.entry?.wokeUpAt;return t&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t)?yes(t<'06:30'):'';}},
 {label:'Daily — Home altar Arati (optional)',value:d=>yes(d.entry?.homeArati)},
 {label:'Daily — Mangala Arati',value:d=>yes(d.entry?.mangalaArati)},
 {label:'Daily — Tulasi Puja',value:d=>yes(d.entry?.tulasiPuja)},
 {label:'Daily — Guru Puja',value:d=>yes(d.entry?.guruPuja)},
 {label:'Daily — Bhagavatam class',value:d=>yes(d.entry?.bhagavatamClass)},
 {label:'Weekly — ISKCON service minutes (target 120/week)',value:d=>number(d.entry?.serviceMinutes)},
 {label:'Weekly — Festival / Sunday feast',value:d=>yes(d.entry?.festivalFeast)},
 {label:'Fortnightly — Preaching activity',value:d=>yes(d.entry?.preaching)},
 {label:'Fortnightly — Mentee meeting',value:d=>yes(d.entry?.mentorMeeting)},
 {label:'Monthly — Morning programme 4:30 AM to class end',value:d=>yes(d.entry?.morning430)},
 {label:'Monthly — Morning programme 7 AM to class end',value:d=>yes(d.entry?.morning700)},
 {label:'Monthly — Humility service',value:d=>yes(d.entry?.humilityService)},
];
export function appendMonthlyTracker(workbook:ExcelJS.Workbook,entries:Entry[],reading:Reading[],from:Date,to:Date){
 const sheet=workbook.addWorksheet('Monthly Progress Tracker');
 sheet.columns=[{width:52},{width:12},...Array.from({length:31},()=>({width:7}))];
 sheet.views=[{state:'frozen',xSplit:2,ySplit:0}];
 sheet.addRow(['Bhakti Steps — monthly devotional progress']);
 sheet.addRow(['Blank = not recorded / outside selected date range. Total = sum of numbers or count of Yes.']);
 const groups=new Map<string,{name:string;month:string;days:Map<string,Day>}>();
 function obtain(userId:string,name:string,date:Date){
  const key=dayKey(date),month=key.slice(0,7),groupKey=userId+':'+month;
  const group=groups.get(groupKey)??{name,month,days:new Map<string,Day>()};groups.set(groupKey,group);
  const day=group.days.get(key)??{reading:0};group.days.set(key,day);return day;
 }
 for(const entry of entries)obtain(entry.userId,entry.user.fullName,entry.entryDate).entry=entry;
 for(const log of reading)obtain(log.userId,log.user.fullName,log.entryDate).reading+=log.minutes;
 for(const group of [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.month.localeCompare(b.month))){
  sheet.addRow([]);const heading=sheet.addRow([group.name+' | '+group.month]);heading.font={bold:true,color:{argb:'FF25416F'}};
  const header=sheet.addRow(['Practice','Total',...Array.from({length:31},(_,i)=>i+1)]);
  header.font={bold:true,color:{argb:'FFFFFFFF'}};header.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF25416F'}};
  for(const field of fields){
   const values=Array.from({length:31},(_,i)=>{
    const key=group.month+'-'+String(i+1).padStart(2,'0');
    if(key<dayKey(from)||key>dayKey(to))return '';
    const d=group.days.get(key);return d?field.value(d):'';
   });
   const observed=values.filter(v=>v!=='');
   const total=observed.length?observed.reduce<number>((n,v)=>n+(typeof v==='number'?v:v==='Yes'?1:0),0):'';
   const row=sheet.addRow([field.label,total,...values]);row.getCell(1).alignment={wrapText:true};
  }
 }
}
