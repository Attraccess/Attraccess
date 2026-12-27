// The request bodies of the slicer routes. Nested shapes are checked by the services they go to.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  MAX_CONCURRENCY,
  MAX_MODEL_MB,
  MAX_PROFILE_BYTES,
  MAX_RETENTION_DAYS,
  MAX_TIMEOUT_MINUTES,
  MAX_UNANSWERED_WRITES,
} from '../../shared/slicer/limits';
import type { PlateObject, SliceChoices, SlicingSetup, WriteIds } from '../../shared/slicer/types';

const given = (_: unknown, value: unknown) => value !== undefined;
/** For values where null means something: removing, or "never". */
const set = (_: unknown, value: unknown) => value !== undefined && value !== null;

export class SlicerSettingsDto {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Null removes the connection' })
  @ValidateIf(set)
  @IsString()
  @MaxLength(500)
  url?: string | null;

  @ApiPropertyOptional({ type: String, description: 'Write only; left out: keep the stored one' })
  @ValidateIf(given)
  @IsString()
  @MaxLength(512)
  token?: string;

  @ApiPropertyOptional({ type: Number })
  @ValidateIf(given)
  @IsInt()
  @Min(1)
  @Max(MAX_CONCURRENCY)
  concurrency?: number;

  @ApiPropertyOptional({ type: Number })
  @ValidateIf(given)
  @IsInt()
  @Min(1)
  @Max(MAX_TIMEOUT_MINUTES)
  timeoutMinutes?: number;

  @ApiPropertyOptional({ type: Number })
  @ValidateIf(given)
  @IsInt()
  @Min(1)
  @Max(MAX_MODEL_MB)
  maxModelMb?: number;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Null keeps unused models for ever' })
  @ValidateIf(set)
  @IsInt()
  @Min(1)
  @Max(MAX_RETENTION_DAYS)
  retentionDays?: number | null;
}

export class SlicingSetupDto {
  @ApiPropertyOptional({ type: Boolean })
  @ValidateIf(given)
  @IsBoolean()
  membersMaySlice?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @ValidateIf(given)
  @IsBoolean()
  membersAdvanced?: boolean;

  @ApiPropertyOptional({ type: Object, nullable: true, description: 'Null: the printer cannot slice' })
  @ValidateIf(set)
  @IsObject()
  setup?: SlicingSetup | null;
}

export class ImportProfileDto {
  @ApiProperty({ type: String, description: 'The JSON OrcaSlicer exports for one profile' })
  @IsString()
  @MaxLength(MAX_PROFILE_BYTES)
  content!: string;
}

export class SliceProjectDto {
  @ApiPropertyOptional({ type: String })
  @ValidateIf(given)
  @IsString()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({ type: [Object] })
  @ValidateIf(given)
  @IsArray()
  @IsObject({ each: true })
  objects?: PlateObject[];

  @ApiPropertyOptional({ type: Object })
  @ValidateIf(given)
  @IsObject()
  choices?: SliceChoices;

  @ApiPropertyOptional({
    type: String,
    description: 'The revision this change starts from; needed for the plate and the choices',
  })
  @ValidateIf(given)
  @IsString()
  @MaxLength(64)
  revision?: string;

  @ApiPropertyOptional({ type: String, description: 'An id the client gives this change, to know it again' })
  @ValidateIf(given)
  @IsString()
  @MaxLength(36)
  writeId?: string;

  @ApiPropertyOptional({ type: [String], description: 'The ids of own changes that got no answer' })
  @ValidateIf(given)
  @IsArray()
  @ArrayMaxSize(MAX_UNANSWERED_WRITES)
  @IsString({ each: true })
  @MaxLength(36, { each: true })
  unanswered?: string[];

  @ApiPropertyOptional({
    type: [String],
    enum: ['common', 'printer'],
    description: 'The parts in which one of those holds something else than this change',
  })
  @ValidateIf(given)
  @IsArray()
  @ArrayMaxSize(2)
  @IsIn(['common', 'printer'], { each: true })
  differs?: (keyof WriteIds)[];
}

export class SlicedPrintersDto {
  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMaxSize(200)
  @IsInt({ each: true })
  printerIds!: number[];
}
