import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { LeadershipController } from './leadership.controller';
import { LeadershipService } from './leadership.service';
@Module({imports:[PrismaModule],controllers:[LeadershipController],providers:[LeadershipService]})
export class LeadershipModule {}
