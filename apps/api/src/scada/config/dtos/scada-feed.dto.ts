import { ScadaPersonalData } from '@attraccess/application-models';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDefined, IsEnum, IsObject, IsString, Matches, ValidateIf, ValidateNested } from 'class-validator';

/** A Sparkplug group, edge node or host id: it is a segment of an MQTT topic. Not only spaces. */
export const SPARKPLUG_ID_PATTERN = /^(?!\s*$)[^+/#\p{Cc}]{1,64}$/u;
const ID_MESSAGE = (property: string) => `${property} must be 1 to 64 characters without "+", "/" or "#"`;

/** The global implicit conversion would turn the string "false" into true: only a real boolean is a switch. */
const AsSent = () => Transform(({ obj, key }) => obj[key]);

export class ScadaCategoriesDto {
  @ApiProperty({ type: Boolean, description: 'Resource status, operating state and health reason' })
  @AsSent()
  @IsBoolean()
  resourceState!: boolean;

  @ApiProperty({ type: Boolean, description: 'Running and last ended usage sessions' })
  @AsSent()
  @IsBoolean()
  usageSessions!: boolean;

  @ApiProperty({ type: Boolean, description: 'Granted and denied attempts by reason' })
  @AsSent()
  @IsBoolean()
  releaseDecisions!: boolean;

  @ApiProperty({ type: Boolean, description: 'Meter values and consumption' })
  @AsSent()
  @IsBoolean()
  meters!: boolean;

  @ApiProperty({ type: Boolean, description: 'Active and due maintenance and open requests' })
  @AsSent()
  @IsBoolean()
  maintenance!: boolean;

  @ApiProperty({ type: Boolean, description: 'Readers and their connection state' })
  @AsSent()
  @IsBoolean()
  deviceHealth!: boolean;
}

export class UpdateScadaFeedDto {
  @ApiProperty({ type: Boolean, description: 'Whether the feed is published to this MQTT server' })
  @AsSent()
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ type: String, example: 'Attraccess', maxLength: 64 })
  @IsString()
  @Matches(SPARKPLUG_ID_PATTERN, { message: ID_MESSAGE('groupId') })
  groupId!: string;

  @ApiProperty({ type: String, example: 'attraccess-workshop', maxLength: 64 })
  @IsString()
  @Matches(SPARKPLUG_ID_PATTERN, { message: ID_MESSAGE('edgeNodeId') })
  edgeNodeId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'When set, births are only published while this Sparkplug host application is online',
    maxLength: 64,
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
    description: 'Per plugin name whether its data is published; a plugin without an entry is on',
  })
  @IsObject()
  pluginCategories!: Record<string, boolean>;

  @ApiProperty({ enum: ScadaPersonalData, enumName: 'ScadaPersonalData' })
  @IsEnum(ScadaPersonalData)
  personalData!: ScadaPersonalData;
}

export class ScadaFeedPluginDto {
  @ApiProperty({ type: String, description: 'The plugin that contributes data' })
  name!: string;

  @ApiProperty({ type: Boolean, description: 'Whether some of its metrics are personal data' })
  hasPersonalMetrics!: boolean;
}

export class ScadaFeedDto extends UpdateScadaFeedDto {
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
