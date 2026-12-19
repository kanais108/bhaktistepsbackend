import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, ValidateNested } from 'class-validator';
import { CreateEventDto } from './create-event.dto';

export class EventOccurrenceDto {
  @IsDateString()
  startsAt: string;

  @IsDateString()
  endsAt: string;
}

export class CreateEventSeriesDto extends CreateEventDto {
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(52)
  @ValidateNested({ each: true })
  @Type(() => EventOccurrenceDto)
  occurrences: EventOccurrenceDto[];
}
