import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { LeadershipController } from './leadership.controller';
import { LeadershipService } from './leadership.service';
import { WorkspaceController } from './workspace.controller';
import { WorkspaceService } from './workspace.service';
@Module({imports:[PrismaModule],controllers:[LeadershipController,WorkspaceController],providers:[LeadershipService,WorkspaceService]})
export class LeadershipModule {}
