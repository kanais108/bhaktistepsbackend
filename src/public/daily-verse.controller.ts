import { BadRequestException, Controller, Get, Header, Query } from '@nestjs/common';
import { dailyVerseForDate } from './daily-verse.catalog';

@Controller('daily-verse')
export class DailyVerseController {
  // Public, read-only, contains no personal information. Do not cache across
  // days or after a catalogue correction.
  @Get()
  @Header('Cache-Control', 'no-store')
  today(@Query('day') day?: string) {
    try {
      return dailyVerseForDate(day);
    } catch (error) {
      if (error instanceof RangeError) {
        throw new BadRequestException('Use a valid YYYY-MM-DD date');
      }
      throw error;
    }
  }
}
