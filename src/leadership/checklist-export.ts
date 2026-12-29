import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { ChecklistField } from './workspace-validation';
type ExportData={title:string;memberName:string;updatedAt:string;items:ChecklistField[];answers:Record<string,string>};
export async function checklistExcel(data:ExportData){
 const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet('Checklist');
 sheet.columns=[{width:24},{width:62},{width:82}];
 sheet.addRow([data.title]);sheet.mergeCells('A1:C1');sheet.getRow(1).font={bold:true,size:17,color:{argb:'FF075E68'}};
 sheet.addRow(['Member',data.memberName]);sheet.addRow(['Last saved (UTC)',data.updatedAt]);
 sheet.addRow(['Section','Checklist item','Recorded response']);
 sheet.getRow(4).eachCell(c=>{c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF075E68'}};c.font={bold:true,color:{argb:'FFFFFFFF'}};});
 for(const field of data.items){const a=data.answers[field.key]||'Not recorded';const row=sheet.addRow([field.section,field.label,a]);row.alignment={vertical:'top',wrapText:true};row.height=Math.min(400,Math.max(32,Math.ceil(a.length/65)*16,Math.ceil(field.label.length/48)*16));}
 sheet.views=[{state:'frozen',ySplit:4}];sheet.pageSetup={paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0};
 return Buffer.from(await wb.xlsx.writeBuffer());
}
// Lightweight, dependency-free A4 PDF using WinAnsi standard fonts. Reject
// characters outside the supported repertoire instead of corrupting responses;
// Excel is the lossless Unicode export.
const special:Record<string,number>={'€':128,'‚':130,'ƒ':131,'„':132,'…':133,'†':134,'‡':135,'ˆ':136,'‰':137,'Š':138,'‹':139,'Œ':140,'Ž':142,'‘':145,'’':146,'“':147,'”':148,'•':149,'–':150,'—':151,'˜':152,'™':153,'š':154,'›':155,'œ':156,'ž':158,'Ÿ':159};
function pdfString(text:string){
 let out='';
 for(const ch of text){
  const cp=ch.codePointAt(0)!;
  const byte=cp>=32&&cp<=126||cp>=160&&cp<=255?cp:special[ch];
  if(byte===undefined)throw new BadRequestException('PDF supports Latin/English text. Use Excel to preserve other scripts.');
  if(byte===40||byte===41||byte===92)out+='\\'+String.fromCharCode(byte);
  else if(byte>126)out+='\\'+byte.toString(8).padStart(3,'0');
  else out+=ch;
 }
 return '('+out+')';
}
function wrap(text:string,max:number){
 const lines:string[]=[];
 for(const paragraph of text.replace(/\r\n?/g,'\n').replace(/\t/g,' ').split('\n')){
  let line='';
  for(const word of paragraph.split(/ +/)){
   if(!word)continue;
   const pieces=word.match(new RegExp('.{1,'+max+'}','gu'))??[];
   for(const part of pieces){
    if(line.length&&line.length+part.length+1>max){lines.push(line);line='';}
    line+=(line?' ':'')+part;
   }
  }
  lines.push(line);
 }
 return lines;
}
export function checklistPdf(data:ExportData){
 const pages:string[]=[];let cmds:string[]=[];let y=770;
 const draw=(line:string,bold=false,size=10)=>{cmds.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf 42 '+y+' Td '+pdfString(line)+' Tj ET');y-=size+5;};
 const endPage=()=>{cmds.push('BT /F1 9 Tf 42 28 Td '+pdfString('Confidential • page '+(pages.length+1))+' Tj ET');pages.push(cmds.join('\n'));cmds=[];y=770;};
 const text=(value:string,bold=false,size=10)=>{for(const line of wrap(value,Math.max(24,Math.floor(500/size)))){if(y<50)endPage();draw(line,bold,size);}};
 text(data.title,true,17);text('Member: '+data.memberName,true,11);text('Last saved (UTC): '+data.updatedAt);y-=10;
 let section='';
 for(const item of data.items){
  if(item.section!==section){section=item.section;if(y<105)endPage();text(section,true,12);}
  if(y<80)endPage();text(item.label,true);text(data.answers[item.key]||'Not recorded');y-=7;
 }
 endPage();
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
 const ids:number[]=[];
 for(const page of pages){const id=objects.length+1;ids.push(id);objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(id+1)+' 0 R >>');objects.push('<< /Length '+Buffer.byteLength(page,'ascii')+' >>\nstream\n'+page+'\nendstream');}
 objects[1]='<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.map(i=>i+' 0 R').join(' ')+'] >>';
 let result='%PDF-1.4\n';const offsets=[0];
 objects.forEach((obj,i)=>{offsets.push(Buffer.byteLength(result,'ascii'));result+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';});
 const xref=Buffer.byteLength(result,'ascii');
 result+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return Buffer.from(result,'ascii');
}
