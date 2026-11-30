import { Body, Controller, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BookDistributionService } from './book-distribution.service';
type AuthRequest = { user: { userId: string } };
@Controller('book-distribution')
@UseGuards(JwtAuthGuard)
export class BookDistributionController {
  constructor(private readonly service: BookDistributionService) {}
  @Get('campaigns') list(@Req() req: AuthRequest) { return this.service.campaigns(req.user.userId); }
  @Post('campaigns') create(@Req() req: AuthRequest, @Body() body: Record<string, unknown>) { return this.service.createCampaign(req.user.userId, body ?? {}); }
  @Post('campaigns/:id/books') addBook(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.service.addBook(req.user.userId, id, body ?? {}); }
  @Get('campaigns/:id') overview(@Req() req: AuthRequest, @Param('id') id: string) { return this.service.overview(req.user.userId, id); }
  @Put('campaigns/:id/entries') save(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.service.save(req.user.userId, id, body ?? {}); }
  @Get('campaigns/:id/report') report(@Req() req: AuthRequest, @Param('id') id: string, @Query('groupId') group?: string, @Query('fromDate') from?: string, @Query('toDate') to?: string) { return this.service.report(req.user.userId, id, group, from, to); }
}
