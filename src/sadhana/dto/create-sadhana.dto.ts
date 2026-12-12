import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateSadhanaDto {
  @IsUUID()
  userId: string;

  @IsDateString()
  entryDate: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(64)
  japaRounds?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(64)
  japaBefore6?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(64)
  japaBy10?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(64)
  japaTarget?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  hearingPrabhupadaMinutes?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  hearingGuruMinutes?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  hearingOtherMinutes?: number | null;

  @IsOptional()
  @IsBoolean()
  homeArati?: boolean | null;

  @IsOptional()
  @IsBoolean()
  preaching?: boolean | null;

  @IsOptional()
  @IsBoolean()
  mentorMeeting?: boolean | null;

  @IsOptional()
  @IsBoolean()
  festivalFeast?: boolean | null;

  @IsOptional()
  @IsBoolean()
  morning430?: boolean | null;

  @IsOptional()
  @IsBoolean()
  morning700?: boolean | null;

  @IsOptional()
  @IsBoolean()
  humilityService?: boolean | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  serviceCategory?: string | null;

  @IsOptional()
  @IsBoolean()
  mangalaArati?: boolean;

  @IsOptional()
  @IsBoolean()
  tulasiPuja?: boolean;

  @IsOptional()
  @IsBoolean()
  guruPuja?: boolean;

  @IsOptional()
  @IsBoolean()
  bhagavatamClass?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  readingMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  serviceMinutes?: number;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  sleptAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  wokeUpAt?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}
