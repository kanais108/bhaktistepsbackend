import { Module } from '@nestjs/common';
import { PublicController } from './public.controller';
import { DailyVerseController } from './daily-verse.controller';

@Module({
  controllers: [PublicController, DailyVerseController],
})
export class PublicModule {}
