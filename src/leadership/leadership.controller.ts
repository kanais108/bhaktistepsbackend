import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LeadershipService } from './leadership.service';
type ActorRequest={user:{userId:string}};
@UseGuards(JwtAuthGuard)
@Controller('leadership')
export class LeadershipController {
 constructor(private readonly service:LeadershipService){}
 @Get('roster') @Header('Cache-Control','no-store')
 roster(@Req() req:ActorRequest){return this.service.roster(req.user.userId);}
 @Get('care') @Header('Cache-Control','no-store')
 care(@Req() req:ActorRequest){return this.service.care(req.user.userId);}
 @Post('care') createCare(@Req() req:ActorRequest,@Body() body:any){return this.service.createCare(req.user.userId,body);}
 @Patch('care/:id/complete') complete(@Req() req:ActorRequest,@Param('id') id:string){return this.service.completeCare(req.user.userId,id);}
 @Delete('care/:id') remove(@Req() req:ActorRequest,@Param('id') id:string){return this.service.removeCare(req.user.userId,id);}
 @Get('inbox') @Header('Cache-Control','no-store')
 inbox(@Req() req:ActorRequest){return this.service.inbox(req.user.userId);}
 @Patch('inbox/:id/read') read(@Req() req:ActorRequest,@Param('id') id:string){return this.service.read(req.user.userId,id);}
 @Get('preferences') preferences(@Req() req:ActorRequest){return this.service.preferences(req.user.userId);}
 @Patch('preferences') preference(@Req() req:ActorRequest,@Body() body:any){return this.service.setPreference(req.user.userId,body?.pushEnabled);}
 @Get('announcements') @Header('Cache-Control','no-store')
 sent(@Req() req:ActorRequest){return this.service.sent(req.user.userId);}
 @Post('announcements') announce(@Req() req:ActorRequest,@Body() body:any){return this.service.announce(req.user.userId,body);}
 @Get('zoom') @Header('Cache-Control','no-store')
 zoom(@Req() req:ActorRequest){return this.service.zoom(req.user.userId);}
 @Post('zoom/import') importZoom(@Req() req:ActorRequest,@Body() body:any){return this.service.importZoom(req.user.userId,body);}
 @Post('report/email')
 emailReport(@Req() req:ActorRequest,@Body() body:any){return this.service.emailReport(req.user.userId,body?.day,body?.days);}
 @Get('report') @Header('Cache-Control','no-store')
 async report(@Req() req:ActorRequest,@Query('day') day:string,@Query('days') days:string,@Res() response:Response){
  const buffer=await this.service.report(req.user.userId,day,days??'7');
  response.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  response.setHeader('Content-Disposition','attachment; filename="leadership-report.xlsx"');
  response.send(buffer);
 }
}
