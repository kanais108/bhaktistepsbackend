import { BadRequestException, Body, Controller, ForbiddenException, Post, Req, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { uuid } from '../leadership/leadership-access';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { NotificationsService } from './notifications.service';

type AuthenticatedRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
  };
};

@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService, private readonly db: PrismaService) {}

  @Post('send')
  async sendNotification(@Req() req: AuthenticatedRequest, @Body() body: any) {
    // This is the legacy organisation-wide admin broadcast. Leaders must use
    // the explicitly scoped Leadership Centre announcement endpoint instead.
    const actor = await this.db.user.findUnique({where:{id:req.user.userId},select:{role:true,isActive:true}});
    if (!actor?.isActive || actor.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('Active Super Admin account required for broadcasts');
    }
    const audience = body?.audience;
    if (!['all','role','group'].includes(audience) ||
      (audience === 'role' && !Object.values(UserRole).includes(body.role)) ||
      (audience === 'group' && !uuid(body.groupId)) ||
      typeof body?.title !== 'string' || !body.title.trim() || body.title.length > 100 ||
      typeof body?.body !== 'string' || !body.body.trim() || body.body.length > 600) {
      throw new BadRequestException('Select an explicit audience and valid message');
    }
    return this.notificationsService.send({
      title: body.title,
      body: body.body,
      type: body.type,
      imageUrl: body.imageUrl,
      eventId: body.eventId,
      audience,
      role: body.role,
      groupId: body.groupId,
    });
  }
}
