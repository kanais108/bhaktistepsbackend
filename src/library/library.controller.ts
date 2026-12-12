import { Body, Controller, Get, Param, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LibraryService } from './library.service';
type AuthRequest={user:{userId:string}};
@UseGuards(JwtAuthGuard)
@Controller('library')
export class LibraryController {
 constructor(private readonly service:LibraryService){}
 @Get() list(@Req() req:AuthRequest,@Query('day') day:string){return this.service.list(req.user.userId,day);}
 @Get('report') report(@Req() req:AuthRequest,@Query('memberId') memberId?:string,@Query('fromDate') from?:string,@Query('toDate') to?:string){return this.service.report(req.user.userId,memberId,from,to);}
 @Put(':key/entry') entry(@Req() req:AuthRequest,@Param('key') key:string,@Body() input:Record<string,unknown>){return this.service.saveEntry(req.user.userId,key,input??{});}
 @Put(':key/progress') progress(@Req() req:AuthRequest,@Param('key') key:string,@Body() input:Record<string,unknown>){return this.service.saveProgress(req.user.userId,key,input??{});}
 @Put(':key/reading') reading(@Req() req:AuthRequest,@Param('key') key:string,@Body() input:Record<string,unknown>){return this.service.saveReading(req.user.userId,key,input??{});}
 @Put(':key/tick') tick(@Req() req:AuthRequest,@Param('key') key:string,@Body() input:Record<string,unknown>){return this.service.saveTick(req.user.userId,key,input??{});}
 @Get(':key/history') history(@Req() req:AuthRequest,@Param('key') key:string){return this.service.history(req.user.userId,key);}
}
