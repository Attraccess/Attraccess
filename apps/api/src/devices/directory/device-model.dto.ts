// What a provider says about a device, as the API passes it on.
import {
  DEVICE_HEALTH_STATES,
  type DeviceAction,
  type DeviceArgument,
  type DeviceAttention,
  type DeviceEvent,
  type DeviceEventFilter,
  type DeviceHealth,
  type DeviceHealthState,
  type DeviceOption,
  type DeviceReading,
  type DeviceState,
  type DeviceText,
  type DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import { ApiProperty, ApiPropertyOptional, type ApiPropertyOptions } from '@nestjs/swagger';
import { DevicePictureDto } from '../pictures/device-picture.dto';

const VALUE: ApiPropertyOptions = { oneOf: [{ type: 'number' }, { type: 'boolean' }, { type: 'string' }] };
const ARGUMENT_TYPES = ['text', 'number', 'boolean', 'choice', 'color', 'duration'] as const;
const STATE_TYPES = ['boolean', 'number', 'enum', 'text', 'datetime'] as const;

export class DeviceTextDto implements DeviceText {
  @ApiProperty()
  en!: string;

  @ApiProperty()
  de!: string;
}

export class DeviceHealthDto implements DeviceHealth {
  @ApiProperty({ enum: DEVICE_HEALTH_STATES, enumName: 'DeviceHealthState' })
  state!: DeviceHealthState;

  @ApiProperty({ type: String, nullable: true, description: 'A short code or a sentence' })
  reason!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  since!: string | null;
}

export class DeviceAttentionDto implements DeviceAttention {
  @ApiProperty()
  key!: string;

  @ApiProperty({ enum: ['info', 'warning', 'danger'] })
  severity!: DeviceAttention['severity'];

  @ApiProperty({ type: DeviceTextDto })
  text!: DeviceText;

  @ApiPropertyOptional({ description: 'A page of the app where it can be solved' })
  link?: string;
}

export class DeviceLastKnownDto {
  @ApiProperty(VALUE)
  value!: DeviceValue;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  observedAt!: string | null;
}

export class DeviceReadingDto implements DeviceReading {
  @ApiProperty({ description: 'Without it there is no value: never 0, off or an empty text' })
  available!: boolean;

  @ApiProperty({ ...VALUE, nullable: true })
  value!: DeviceValue | null;

  @ApiProperty({ type: String, nullable: true })
  unit!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  observedAt!: string | null;

  @ApiProperty({ enum: ['fresh', 'stale', 'unknown'] })
  freshness!: DeviceReading['freshness'];

  @ApiProperty({ type: String, nullable: true })
  quality!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Why there is no value: a short code or a sentence' })
  reason!: string | null;

  @ApiProperty({ type: DeviceLastKnownDto, nullable: true })
  lastKnown!: DeviceReading['lastKnown'];
}

export class DeviceOptionDto implements DeviceOption {
  @ApiProperty()
  value!: string;

  @ApiProperty({ type: DeviceTextDto })
  name!: DeviceText;
}

export class DeviceStateDto implements DeviceState {
  @ApiProperty()
  key!: string;

  @ApiProperty({ type: DeviceTextDto })
  name!: DeviceText;

  @ApiProperty({ enum: STATE_TYPES, enumName: 'DeviceStateType' })
  type!: DeviceState['type'];

  @ApiPropertyOptional({ type: String, nullable: true })
  unit?: string | null;

  @ApiPropertyOptional()
  min?: number;

  @ApiPropertyOptional()
  max?: number;

  @ApiPropertyOptional({ type: DeviceOptionDto, isArray: true })
  options?: readonly DeviceOption[];

  @ApiPropertyOptional({ description: 'The text that means true, of a device on an MQTT server' })
  onValue?: string;

  @ApiPropertyOptional({ description: 'The text that means false, of a device on an MQTT server' })
  offValue?: string;

  @ApiPropertyOptional({ description: 'A counter that only grows, until it is reset' })
  cumulative?: boolean;

  @ApiPropertyOptional({ description: 'The device itself can be asked for this value' })
  readable?: boolean;

  @ApiProperty({ type: DeviceReadingDto })
  reading!: DeviceReading;
}

export class DeviceEventFilterDto implements DeviceEventFilter {
  @ApiProperty()
  key!: string;

  @ApiProperty({ type: DeviceTextDto })
  name!: DeviceText;

  @ApiProperty({ enum: ['choice', 'text', 'number'] })
  type!: DeviceEventFilter['type'];

  @ApiPropertyOptional({ type: DeviceOptionDto, isArray: true })
  options?: readonly DeviceOption[];
}

export class DeviceEventDto implements DeviceEvent {
  @ApiProperty()
  key!: string;

  @ApiProperty({ type: DeviceTextDto })
  name!: DeviceText;

  @ApiPropertyOptional({ type: DeviceEventFilterDto, isArray: true })
  filters?: readonly DeviceEventFilter[];

  @ApiPropertyOptional()
  recoversMissed?: boolean;
}

/** Which of the optional fields are set depends on `type`. */
export class DeviceArgumentDto {
  @ApiProperty()
  key!: string;

  @ApiProperty({ type: DeviceTextDto })
  name!: DeviceText;

  @ApiPropertyOptional({ type: DeviceTextDto })
  description?: DeviceText;

  @ApiPropertyOptional()
  required?: boolean;

  @ApiProperty({ enum: ARGUMENT_TYPES, enumName: 'DeviceArgumentType' })
  type!: DeviceArgument['type'];

  @ApiPropertyOptional(VALUE)
  default?: DeviceValue;

  @ApiPropertyOptional()
  multiline?: boolean;

  @ApiPropertyOptional()
  min?: number;

  @ApiPropertyOptional()
  max?: number;

  @ApiPropertyOptional()
  step?: number;

  @ApiPropertyOptional()
  unit?: string;

  @ApiPropertyOptional({ enum: ['slider', 'position', 'colorTemperature'] })
  control?: 'slider' | 'position' | 'colorTemperature';

  @ApiPropertyOptional({ type: DeviceOptionDto, isArray: true })
  options?: readonly DeviceOption[];
}

export class DeviceActionGuardDto {
  @ApiProperty({ type: DeviceTextDto, description: 'What to ask before the action is tried' })
  text!: DeviceText;
}

export class DeviceActionDto implements Omit<DeviceAction, 'arguments'> {
  @ApiProperty()
  key!: string;

  @ApiProperty({ type: DeviceTextDto })
  name!: DeviceText;

  @ApiPropertyOptional({ type: DeviceArgumentDto, isArray: true })
  arguments?: readonly DeviceArgumentDto[];

  @ApiProperty({ type: Number, nullable: true, description: 'Null waits without a limit' })
  timeoutSeconds!: number | null;

  @ApiProperty({ description: 'The device can confirm this action' })
  confirms!: boolean;

  @ApiPropertyOptional({
    type: DeviceActionGuardDto,
    description: 'A test run has to be confirmed first (`confirmed: true`): the action has a real-world effect',
  })
  guard?: DeviceActionGuardDto;
}

export class DevicePartDto {
  @ApiProperty({ description: '`main` is the only part of a device without parts and is not shown' })
  key!: string;

  @ApiProperty({ type: DeviceTextDto })
  name!: DeviceText;

  @ApiPropertyOptional({ description: 'Offers only what belongs to the device as a whole, such as its battery' })
  secondary?: boolean;

  @ApiProperty({ type: DeviceStateDto, isArray: true })
  states!: DeviceStateDto[];

  @ApiProperty({ type: DeviceEventDto, isArray: true })
  events!: readonly DeviceEvent[];

  @ApiProperty({ type: DeviceActionDto, isArray: true })
  actions!: readonly DeviceActionDto[];
}

/** One value of a device, with what is needed to show it. */
export class DeviceValueDto {
  @ApiProperty()
  part!: string;

  @ApiProperty({ type: DeviceTextDto })
  partName!: DeviceText;

  @ApiProperty()
  state!: string;

  @ApiProperty({ type: DeviceTextDto })
  name!: DeviceText;

  @ApiProperty({ enum: STATE_TYPES, enumName: 'DeviceStateType' })
  type!: DeviceState['type'];

  @ApiProperty({ type: String, nullable: true })
  unit!: string | null;

  @ApiProperty({ type: DeviceOptionDto, isArray: true, description: 'Names of the values, if they have any' })
  options!: readonly DeviceOption[];

  @ApiProperty({ type: DeviceReadingDto })
  reading!: DeviceReading;
}

/** What every answer about a device starts with. */
export class DeviceSummaryDto {
  @ApiProperty({ description: 'What flow nodes store as `provider`', example: 'matter' })
  provider!: string;

  @ApiProperty({ example: 'Matter' })
  providerName!: string;

  @ApiProperty({ description: 'Unique in the provider; what flow nodes store as `deviceId`' })
  id!: string;

  @ApiProperty({ description: 'The ID while the device is missing' })
  name!: string;

  @ApiProperty({ type: DeviceHealthDto })
  health!: DeviceHealth;

  @ApiProperty({ description: 'The device can be deleted (`DELETE /devices/{provider}/{deviceId}`)' })
  removable!: boolean;

  @ApiProperty({ description: 'The device can be renamed (`PATCH /devices/{provider}/{deviceId}`)' })
  renamable!: boolean;

  @ApiProperty({ type: DeviceAttentionDto, isArray: true })
  attention!: readonly DeviceAttention[];

  @ApiProperty({ type: String, isArray: true, description: 'Codes of the provider, for its own parts of the page' })
  features!: readonly string[];

  @ApiProperty({ type: DevicePictureDto })
  picture!: DevicePictureDto;
}
