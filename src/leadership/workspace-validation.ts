import { BadRequestException } from '@nestjs/common';
import { dateKey } from '../library/library.service';
export type ChecklistField={key:string;section:string;label:string;type:'yesno'|'text'|'multiline'|'date'};
const types=['yesno','text','multiline','date'];
export function boundedText(v:unknown,max:number,optional=false):string {
 if(typeof v!=='string'||v.length>max||(!optional&&!v.trim()))throw new BadRequestException('Enter valid text');
 return v.trim();
}
export function fieldsFrom(value:unknown):ChecklistField[] {
 if(!Array.isArray(value)||!value.length||value.length>150)throw new BadRequestException('Choose 1–150 checklist items');
 const keys=new Set<string>();
 return value.map(x=>{
  if(!x||typeof x.key!=='string'||!/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(x.key)||keys.has(x.key)||['constructor','prototype','__proto__'].includes(x.key)||!types.includes(x.type))throw new BadRequestException('Invalid checklist item');
  keys.add(x.key);
  return {key:x.key,section:boundedText(x.section,150),label:boundedText(x.label,300),type:x.type};
 });
}
export function answersFrom(fields:ChecklistField[],input:unknown):Record<string,string>{
 if(!input||typeof input!=='object'||Array.isArray(input))throw new BadRequestException('Invalid checklist responses');
 const allowed=new Map(fields.map(f=>[f.key,f]));
 const out:Record<string,string>={};
 for(const [key,value] of Object.entries(input)){
  const field=allowed.get(key);if(!field)throw new BadRequestException('Unknown checklist item');
  if(value===null||value==='')continue;
  const answer=boundedText(value,field.type==='multiline'?3000:field.type==='text'?500:20,true);
  if(!answer)continue;
  if(field.type==='yesno'&&!['Yes','No','Not applicable'].includes(answer))throw new BadRequestException('Choose Yes, No or Not applicable');
  if(field.type==='date')dateKey(answer);
  out[key]=answer;
 }
 return out;
}
export function dateTime(value:unknown){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value))throw new BadRequestException('Choose a valid date and time');
 const date=new Date(value);
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value.slice(0,10))throw new BadRequestException('Invalid date');
 return date;
}
export function revision(value:unknown){
 if(typeof value!=='number'||!Number.isInteger(value)||value<0||value>1000000)throw new BadRequestException('Refresh the checklist');
 return value;
}
