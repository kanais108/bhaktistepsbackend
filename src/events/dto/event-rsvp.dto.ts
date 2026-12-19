import { IsIn } from 'class-validator';
export class EventRsvpDto {
  @IsIn(['going','interested','none'])
  status: 'going' | 'interested' | 'none';
}
