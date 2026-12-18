import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';
import { StoppedFlowDto } from './stopped-flow.dto';
import { rawValue } from '../../forms/dto/raw-value.transform';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Skips validation only when the field is left out; an explicit null is still validated (and rejected). */
const unlessOmitted = ValidateIf((_object: object, value: unknown) => value !== undefined);

export class CreateGlobalFlowDto {
  @ApiProperty({ description: 'The name of the flow', example: 'Notify on starts' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiPropertyOptional({ description: 'What the flow does', nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ description: 'Disabled flows never run. Defaults to true.', example: true })
  @rawValue()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpdateGlobalFlowDto {
  @ApiPropertyOptional({ description: 'The name of the flow', example: 'Notify on starts' })
  @Transform(trim)
  @unlessOmitted
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({ description: 'What the flow does; null clears it', nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ description: 'Disabled flows never run', example: true })
  @rawValue()
  @unlessOmitted
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({
    description:
      'How the flow is edited: with the wizard (simple) or on the canvas (advanced). Only flows of machines can be simple, and only when the wizard shows their whole graph; global flows are always advanced.',
    enum: ['simple', 'advanced'],
  })
  @unlessOmitted
  @IsIn(['simple', 'advanced'])
  editorMode?: 'simple' | 'advanced';
}

export class GlobalFlowDto extends PickType(CreateGlobalFlowDto, ['name'] as const) {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ nullable: true, type: String })
  description: string | null;

  @ApiProperty({ example: true })
  enabled: boolean;

  @ApiProperty({ enum: ['advanced'], example: 'advanced', description: 'Global flows are always edited on the canvas' })
  editorMode: 'advanced';

  @ApiProperty({ enum: ['global'], example: 'global' })
  scope: 'global';

  @ApiProperty({
    description: 'Set while the flow waits for its repair: it has no nodes then and never runs',
    nullable: true,
    type: StoppedFlowDto,
  })
  stopped: StoppedFlowDto | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;
}

export class GlobalFlowSummaryDto extends GlobalFlowDto {
  @ApiProperty({ description: 'How many nodes the flow has', example: 4 })
  nodeCount: number;
}
