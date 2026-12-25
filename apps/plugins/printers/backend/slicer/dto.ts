// The request bodies of the slicer routes. Nested shapes are checked by the services they go to.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsInt, IsObject, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import type { PlateObject, SliceChoices, SlicingSetup } from '../../shared/slicer/types';
import { MAX_CONCURRENCY, MAX_MODEL_MB, MAX_TIMEOUT_MINUTES } from './limits';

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
  @Max(3650)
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
  @MaxLength(262_144)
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
}
