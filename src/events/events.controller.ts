import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Request } from 'express';
import { Event } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { EventsService } from './events.service';
import { CreateEventDto } from './dto/create-event.dto';
import { CreateEventSeriesDto } from './dto/create-event-series.dto';
import { EventRsvpDto } from './dto/event-rsvp.dto';
import { UpdateEventDto } from './dto/update-event.dto';

type AuthenticatedRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
  };
};

@UseGuards(JwtAuthGuard)
@UsePipes(new ValidationPipe({transform:true,whitelist:true}))
@Controller('events')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @UseGuards(RolesGuard)
  @Roles('SERVANT_LEADER', 'SECTOR_LEADER', 'CIRCLE_LEADER', 'SUPER_ADMIN')
  @Post()
  create(
    @Body() createEventDto: CreateEventDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<Event> {
    return this.eventsService.create({
      ...createEventDto,
      startsAt: new Date(createEventDto.startsAt),
      endsAt: new Date(createEventDto.endsAt),
      createdByUserId: req.user.userId,
    });
  }

  @UseGuards(RolesGuard)
  @Roles('SUPER_ADMIN')
  @Post('series')
  createSeries(@Body() dto: CreateEventSeriesDto, @Req() req: AuthenticatedRequest) {
    return this.eventsService.createSeries(dto, req.user.userId);
  }

  @UseGuards(RolesGuard)
  @Roles('SUPER_ADMIN')
  @Patch('series/:id/cancel')
  cancelSeries(@Param('id',ParseUUIDPipe) id:string,@Req() req:AuthenticatedRequest){
    return this.eventsService.cancelSeries(id,req.user.userId);
  }

  @Patch(':id/rsvp')
  setRsvp(@Param('id',ParseUUIDPipe) id:string,@Body() dto:EventRsvpDto,@Req() req:AuthenticatedRequest){
    return this.eventsService.setRsvp(id,req.user.userId,dto.status);
  }

  @Get()
  findAll(@Req() req: AuthenticatedRequest): Promise<Event[]> {
    return this.eventsService.findAllScoped(req.user.userId);
  }

  @UseGuards(RolesGuard)
  @Roles('SERVANT_LEADER', 'SECTOR_LEADER', 'CIRCLE_LEADER', 'SUPER_ADMIN')
  @Patch(':id')
  update(
    @Param('id',ParseUUIDPipe) id: string,
    @Body() updateEventDto: UpdateEventDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.eventsService.update(id, req.user.userId, {
      ...updateEventDto,
      startsAt: updateEventDto.startsAt
        ? new Date(updateEventDto.startsAt)
        : undefined,
      endsAt: updateEventDto.endsAt
        ? new Date(updateEventDto.endsAt)
        : undefined,
    });
  }

  @UseGuards(RolesGuard)
  @Roles('SERVANT_LEADER', 'SECTOR_LEADER', 'CIRCLE_LEADER', 'SUPER_ADMIN')
  @Patch(':id/deactivate')
  deactivate(@Param('id',ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.eventsService.deactivate(id, req.user.userId);
  }
}
