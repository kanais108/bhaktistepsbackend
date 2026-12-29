import { Body, Controller, Get, Header, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WorkspaceService } from './workspace.service';
type Actor={user:{userId:string}};
@UseGuards(JwtAuthGuard)
@Controller('leadership/workspace')
export class WorkspaceController {
 constructor(private readonly s:WorkspaceService){}
 @Get('directory') @Header('Cache-Control','no-store') directory(@Req() r:Actor){return this.s.directory(r.user.userId);}
 @Get('batches') @Header('Cache-Control','no-store') batches(@Req() r:Actor){return this.s.batches(r.user.userId);}
 @Get('initiation-members') @Header('Cache-Control','no-store') initiationMembers(@Req() r:Actor){return this.s.initiationMembers(r.user.userId);}
 @Get('templates') @Header('Cache-Control','no-store') templates(@Req() r:Actor,@Query('kind') kind:string){return this.s.templates(r.user.userId,kind);}
 @Post('templates') createTemplate(@Req() r:Actor,@Body() b:any){return this.s.createTemplate(r.user.userId,b);}
 @Patch('templates/:templateId/items') appendItems(@Req() r:Actor,@Param('templateId') t:string,@Body() b:any){return this.s.appendItems(r.user.userId,t,b);}
 @Get('checklists/:templateId/:memberId') @Header('Cache-Control','no-store') checklist(@Req() r:Actor,@Param('templateId') t:string,@Param('memberId') m:string,@Query('batchId') b?:string){return this.s.checklist(r.user.userId,t,m,b);}
 @Post('checklists/:templateId/:memberId') save(@Req() r:Actor,@Param('templateId') t:string,@Param('memberId') m:string,@Body() b:any){return this.s.saveChecklist(r.user.userId,t,m,b);}
 @Get('checklists/:templateId/:memberId/export') @Header('Cache-Control','no-store')
 async export(@Req() r:Actor,@Param('templateId') t:string,@Param('memberId') m:string,@Query('batchId') b:string|undefined,@Query('format') f:string,@Res() response:Response){
  const buffer=await this.s.exportChecklist(r.user.userId,t,m,b,f);
  response.setHeader('Content-Type',f==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  response.setHeader('Content-Disposition','attachment; filename="checklist.'+f+'"');response.send(buffer);
 }
 @Get('team') @Header('Cache-Control','no-store') team(@Req() r:Actor){return this.s.team(r.user.userId);}
 @Get('meetings') @Header('Cache-Control','no-store') meetings(@Req() r:Actor){return this.s.meetings(r.user.userId);}
 @Post('meetings') createMeeting(@Req() r:Actor,@Body() b:any){return this.s.createMeeting(r.user.userId,b);}
 @Patch('meetings/:meetingId') updateMeeting(@Req() r:Actor,@Param('meetingId') m:string,@Body() b:any){return this.s.updateMeeting(r.user.userId,m,b);}
 @Get('pending-sadhana') @Header('Cache-Control','no-store') pending(@Req() r:Actor,@Query('day') d:string,@Query('groupId') g?:string){return this.s.pendingSadhana(r.user.userId,d,g);}
 @Post('sadhana-reminder') remind(@Req() r:Actor,@Body() b:any){return this.s.remindSadhana(r.user.userId,b);}
}
