// Request bodies of the configuration endpoints. Only their envelope is checked here: the content of snapshot and editor
// metadata is checked by its own parsers (model.ts, editor.ts) and arrives unchanged.
import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { Allow, IsBoolean, IsObject, IsOptional, IsString, ValidateIf, ValidateNested } from 'class-validator';
import type { ConfigurationEditorMetadata } from './editor';

const OPAQUE = { type: 'object', additionalProperties: true } as const;

/** Content another parser checks. The value as sent, because class-transformer's copy lacks keys like `toString`. */
const Opaque = () =>
  applyDecorators(
    Allow(),
    Transform(({ obj, key }) => obj[key]),
  );

const IsNotNull = () => ValidateIf((_, value) => value !== null);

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

export class WagoApplyDto {
  @ApiPropertyOptional({ type: Boolean, description: 'Apply although flows would break' })
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  @ApiPropertyOptional({
    type: WagoExpectedDraftDto,
    description: 'The saved draft to apply; refused when it changed since. Omitted: the saved draft is applied',
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => WagoExpectedDraftDto)
  expectedDraft?: WagoExpectedDraftDto;
}
