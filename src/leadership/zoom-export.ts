import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { dateKey } from '../library/library.service';
import { uuid } from './leadership-access';

export function verifyZoomExport(input: any, secret=process.env.BHAKTI_ZOOM_EXPORT_SECRET) {
  if (!secret || secret.length<32) throw new ServiceUnavailableException('Zoom export integration is not configured');
  if(typeof input?.payload!=='string'||input.payload.length>180000||!/^[A-Za-z0-9_-]+$/.test(input.payload)||
     typeof input.signature!=='string'||!/^[a-f0-9]{64}$/.test(input.signature))
    throw new BadRequestException('Invalid signed Zoom export');
  const mac=createHmac('sha256',secret).update(input.payload).digest();
  if(!timingSafeEqual(mac,Buffer.from(input.signature,'hex')))throw new BadRequestException('Unverified Zoom export');
  let report:any;
  try { report=JSON.parse(Buffer.from(input.payload,'base64url').toString('utf8')); }
  catch { throw new BadRequestException('Invalid report'); }
  if(report?.version!==1||typeof report.reportId!=='string'||!/^[a-f0-9]{24}$/.test(report.reportId)||
    typeof report.timezone!=='string'||report.timezone.length>100||!Array.isArray(report.participants)||report.participants.length>500||
    !report.participants.every((r:any)=>r&&typeof r.name==='string'&&r.name.length<=300&&Number.isInteger(r.minutes)&&r.minutes>=0&&r.minutes<=1440))
    throw new BadRequestException('Invalid report data');
  const sessionDay=dateKey(report.day);
  if(sessionDay.getTime()>Date.now()+86400000||sessionDay.getUTCFullYear()<2020)throw new BadRequestException('Invalid report day');
  try {new Intl.DateTimeFormat('en',{timeZone:report.timezone});}catch{throw new BadRequestException('Invalid report timezone');}
  return {reportId:report.reportId as string,sessionDay,timezone:report.timezone as string,
    participants:report.participants as Array<{name:string;minutes:number}>};
}
export function checkedMapping(input:unknown, count:number): Array<{index:number;memberId:string}> {
  if(!Array.isArray(input)||!input.length||input.length>200||
     input.some(r=>!r||!Number.isInteger(r.index)||r.index<0||r.index>=count||!uuid(r.memberId)))
    throw new BadRequestException('Review and select participant matches');
  if(new Set(input.map(r=>r.index)).size!==input.length||new Set(input.map(r=>r.memberId)).size!==input.length)
    throw new BadRequestException('Each participant and devotee may be selected once');
  return input.map(r=>({index:r.index,memberId:r.memberId}));
}
