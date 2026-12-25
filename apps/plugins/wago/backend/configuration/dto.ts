// Request bodies of the configuration endpoints. Only their envelope is checked here: snapshot, editor metadata and
// preset application have their own parsers (model.ts, editor.ts) and arrive unchanged.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { Allow, IsArray, IsBoolean, IsObject, IsOptional, IsString, ValidateNested } from 'class-validator';
import type { ConfigurationEditorMetadata } from './editor';
import type { WagoConfigurationSnapshot, WagoPresetApplication } from './model';

const OPAQUE = { type: 'object', additionalProperties: true } as const;

export class WagoRejectionAcknowledgementDto {
  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  contentHash?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  reportedAt?: string;
}

export class WagoRollbackDto {
  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  sourceHash?: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Null when nothing is published yet' })
  @IsOptional()
  @IsString()
  currentHash?: string | null;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  draftHash?: string;
}

export class WagoPublishDto {
  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  reviewedHash?: string;
}

export class WagoValidateDraftDto {
  @ApiPropertyOptional(OPAQUE)
  @Allow()
  snapshot?: unknown;
}

/** The draft the editor started from. */
export class WagoExpectedDraftDto {
  @ApiProperty({ type: String })
  @IsString()
  snapshot!: string;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  presetProvenance!: string | null;

  @ApiProperty({ type: String })
  @IsString()
  updatedAt!: string;
}

export class WagoSaveDraftDto {
  @ApiPropertyOptional(OPAQUE)
  @Allow()
  snapshot?: unknown;

  @ApiPropertyOptional(OPAQUE)
  @Allow()
  metadata?: ConfigurationEditorMetadata;

  /** Null: the editor saw no draft. Omitted: the saved draft is not compared. */
  @ApiPropertyOptional({ type: WagoExpectedDraftDto, nullable: true })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => WagoExpectedDraftDto)
  expectedDraft?: WagoExpectedDraftDto | null;
}

export class WagoPreviewPresetDto {
  @ApiProperty(OPAQUE)
  @IsObject({ message: 'application is required' })
  application!: WagoPresetApplication;

  @ApiPropertyOptional(OPAQUE)
  @Allow()
  snapshot?: WagoConfigurationSnapshot;
}

export class WagoApplyPresetDto extends WagoPreviewPresetDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selectedPaths?: string[];

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  previewedDraftHash?: string;
}
