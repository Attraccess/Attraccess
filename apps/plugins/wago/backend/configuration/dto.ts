// Request bodies of the configuration endpoints. Only their envelope is checked here: the content of snapshot, editor
// metadata and preset application is checked by its own parsers (model.ts, editor.ts) and arrives unchanged.
import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { Allow, IsArray, IsBoolean, IsObject, IsOptional, IsString, ValidateIf, ValidateNested } from 'class-validator';
import type { ConfigurationEditorMetadata } from './editor';
import type { WagoConfigurationSnapshot, WagoPresetApplication } from './model';

const OPAQUE = { type: 'object', additionalProperties: true } as const;

/** Content another parser checks. The value as sent, because class-transformer's copy lacks keys like `toString`. */
const Opaque = () =>
  applyDecorators(
    Allow(),
    Transform(({ obj, key }) => obj[key]),
  );

const IsPresent = () => ValidateIf((_, value) => value !== undefined);
const IsNotNull = () => ValidateIf((_, value) => value !== null);

/** The rejection the operator reviewed, as listed with the revision. */
export class WagoRejectionAcknowledgementDto {
  @ApiProperty({ type: String })
  @IsString()
  contentHash!: string;

  @ApiProperty({ type: String })
  @IsString()
  reportedAt!: string;
}

/** The hashes come from the preview of the revision; a rollback is refused when they no longer match. */
export class WagoRollbackDto {
  @ApiPropertyOptional({ type: Boolean, description: 'Roll back although flows are affected' })
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  @ApiProperty({ type: String, description: 'Content hash of the previewed revision' })
  @IsString()
  sourceHash!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Content hash of the current revision in the preview; null when nothing is published yet',
  })
  @IsNotNull()
  @IsString()
  currentHash!: string | null;

  @ApiProperty({ type: String, description: 'draftHash of the preview' })
  @IsString()
  draftHash!: string;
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
  @ApiPropertyOptional({ ...OPAQUE, description: 'Omitted: the saved draft is validated' })
  @Opaque()
  snapshot?: unknown;
}

/** The draft the editor started from. */
export class WagoExpectedDraftDto {
  @ApiProperty({ type: String })
  @IsString()
  snapshot!: string;

  @ApiProperty({ type: String, nullable: true })
  @IsNotNull()
  @IsString()
  presetProvenance!: string | null;

  @ApiProperty({ type: String })
  @IsString()
  updatedAt!: string;
}

export class WagoSaveDraftDto {
  @ApiProperty(OPAQUE)
  @Opaque()
  @IsObject()
  snapshot!: unknown;

  @ApiPropertyOptional({ ...OPAQUE, description: 'Channel names and applied presets. Omitted: the saved ones stay' })
  @Opaque()
  metadata?: ConfigurationEditorMetadata;

  @ApiPropertyOptional({
    type: WagoExpectedDraftDto,
    nullable: true,
    description:
      'The saved draft the changes are based on; refused when it changed since. Null: there was none. Omitted: any saved draft is replaced',
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => WagoExpectedDraftDto)
  expectedDraft?: WagoExpectedDraftDto | null;
}

export class WagoPreviewPresetDto {
  @ApiProperty(OPAQUE)
  @Opaque()
  @IsObject({ message: 'application is required' })
  application!: WagoPresetApplication;

  @ApiPropertyOptional({ ...OPAQUE, description: 'Omitted: the saved draft is used' })
  @Opaque()
  @IsPresent()
  @IsObject()
  snapshot?: WagoConfigurationSnapshot;
}

export class WagoApplyPresetDto extends WagoPreviewPresetDto {
  @ApiPropertyOptional({ type: [String], description: 'Paths of the previewed changes to apply. Omitted: none' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selectedPaths?: string[];

  @ApiProperty({ type: String, description: 'draftHash of the preview' })
  @IsString()
  previewedDraftHash!: string;
}
