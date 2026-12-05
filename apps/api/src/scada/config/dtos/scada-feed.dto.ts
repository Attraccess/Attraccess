import { SPARKPLUG_ID_MAX_LENGTH, SPARKPLUG_ID_PATTERN, ScadaPersonalData } from '@attraccess/application-models';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { rawValue } from '../../../resources/forms/dto/raw-value.transform';

const ID_MESSAGE = (property: string) =>
  `${property} must be 1 to ${SPARKPLUG_ID_MAX_LENGTH} characters without "+", "/" or "#"`;

const PUBLISH_VALUES_DESCRIPTION =
  'After each NBIRTH and DBIRTH, publish the current values once more as NDATA and DDATA, for SCADA hosts such as ' +
  'WAGO VC Hub that take no values from births.';

export class ScadaCategoriesDto {
  @ApiProperty({ type: Boolean, description: 'Resource status, operating state and health reason' })
  @rawValue()
  @IsBoolean()
  resourceState!: boolean;

  @ApiProperty({ type: Boolean, description: 'Running and last ended usage sessions' })
  @rawValue()
  @IsBoolean()
  usageSessions!: boolean;

  @ApiProperty({ type: Boolean, description: 'Granted and denied attempts by reason' })
  @rawValue()
  @IsBoolean()
  releaseDecisions!: boolean;

  @ApiProperty({ type: Boolean, description: 'Meter values and consumption' })
  @rawValue()
  @IsBoolean()
  meters!: boolean;

  @ApiProperty({ type: Boolean, description: 'Active and due maintenance and open requests' })
  @rawValue()
  @IsBoolean()
  maintenance!: boolean;

  @ApiProperty({ type: Boolean, description: 'Readers and their connection state' })
  @rawValue()
  @IsBoolean()
  deviceHealth!: boolean;
}

export class UpdateScadaFeedDto {
  @ApiProperty({ type: Boolean, description: 'Whether the feed is published to this MQTT server' })
  @rawValue()
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ type: String, example: 'Attraccess', maxLength: SPARKPLUG_ID_MAX_LENGTH })
  @IsString()
  @Matches(SPARKPLUG_ID_PATTERN, { message: ID_MESSAGE('groupId') })
  groupId!: string;

  @ApiProperty({ type: String, example: 'attraccess-workshop', maxLength: SPARKPLUG_ID_MAX_LENGTH })
  @IsString()
  @Matches(SPARKPLUG_ID_PATTERN, { message: ID_MESSAGE('edgeNodeId') })
  edgeNodeId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'When set, births are only published while this Sparkplug host application is online',
    maxLength: SPARKPLUG_ID_MAX_LENGTH,
  })
  @ValidateIf((dto: UpdateScadaFeedDto) => dto.primaryHostId !== null)
  @IsString()
  @Matches(SPARKPLUG_ID_PATTERN, { message: ID_MESSAGE('primaryHostId') })
  primaryHostId!: string | null;

  @ApiProperty({ type: ScadaCategoriesDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ScadaCategoriesDto)
  categories!: ScadaCategoriesDto;

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'boolean' },
    description:
      'Per plugin name whether its data is published. A plugin without an entry is on, unless some of its metrics are personal',
  })
  @IsObject()
  pluginCategories!: Record<string, boolean>;

  @ApiProperty({ enum: ScadaPersonalData, enumName: 'ScadaPersonalData' })
  @IsEnum(ScadaPersonalData)
  personalData!: ScadaPersonalData;

  @ApiProperty({
    type: Boolean,
    required: false,
    description: `${PUBLISH_VALUES_DESCRIPTION} Left out, the stored value stays (on for a new feed).`,
  })
  @IsOptional()
  @rawValue()
  @IsBoolean()
  publishValuesAfterBirth?: boolean;
}

export class ScadaFeedPluginDto {
  @ApiProperty({ type: String, description: 'The plugin that contributes data' })
  name!: string;

  @ApiProperty({ type: Boolean, description: 'Whether some of its metrics are personal data' })
  hasPersonalMetrics!: boolean;
}

export class ScadaFeedDto extends UpdateScadaFeedDto {
  @ApiProperty({ type: Boolean, description: PUBLISH_VALUES_DESCRIPTION })
  override publishValuesAfterBirth!: boolean;

  @ApiProperty({ type: [ScadaFeedPluginDto], description: 'The plugins that contribute data to the feed' })
  plugins!: ScadaFeedPluginDto[];
}

export enum ScadaFeedState {
  DISABLED = 'disabled',
  CONNECTED = 'connected',
  WAITING_FOR_HOST = 'waiting_for_host',
  DISCONNECTED = 'disconnected',
}

export class ScadaFeedStatusDto {
  @ApiProperty({ enum: ScadaFeedState, enumName: 'ScadaFeedState' })
  state!: ScadaFeedState;

  @ApiProperty({ type: Number, nullable: true, description: 'bdSeq of the current connection' })
  bdSeq!: number | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastBirthAt!: string | null;

  @ApiProperty({ type: Number, description: 'Devices of the last birth, plus or minus those born or died since' })
  publishedDevices!: number;

  @ApiProperty({ type: Number, description: 'Messages sent on the current connection' })
  messagesSent!: number;

  @ApiProperty({ type: String, nullable: true })
  lastError!: string | null;
}
