import {
  DEVICE_ACTION_OUTCOMES,
  type DeviceActionOutcome,
  type DeviceOption,
  type DeviceState,
  type DeviceText,
  type DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { DeviceOptionDto, DeviceTextDto, STATE_TYPES } from '../directory/device-model.dto';
import { DEVICE_INTERRUPTION_MODES, type DeviceInterruptionMode } from './desired-state-store.port';

const MODE =
  '`restore`: every remembered state, on and off. `off`: only what a flow switched off. `none`: nothing is restored';

export class SaveDeviceInterruptionDto {
  @ApiProperty({ enum: DEVICE_INTERRUPTION_MODES, enumName: 'DeviceInterruptionMode', description: MODE })
  @IsIn(DEVICE_INTERRUPTION_MODES)
  mode!: DeviceInterruptionMode;
}

export class RememberedDeviceStateDto {
  @ApiProperty({ description: 'The `key` of the part' })
  part!: string;

  @ApiProperty({ type: DeviceTextDto })
  partName!: DeviceText;

  @ApiProperty({ description: 'The `key` of the state; a device may have no such state to report' })
  state!: string;

  @ApiProperty({
    type: DeviceTextDto,
    description: 'Of the state, or of the action when the device reports no such state',
  })
  name!: DeviceText;

  @ApiProperty({
    enum: STATE_TYPES,
    enumName: 'DeviceStateType',
    nullable: true,
    description: 'Null when the device reports no such state',
  })
  type!: DeviceState['type'] | null;

  @ApiProperty({ type: String, nullable: true })
  unit!: string | null;

  @ApiProperty({ type: DeviceOptionDto, isArray: true })
  options!: readonly DeviceOption[];

  @ApiProperty({ oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }] })
  value!: DeviceValue;
}

export class DeviceRestoreResultDto {
  @ApiProperty({ description: 'The `key` of the part' })
  part!: string;

  @ApiProperty({ type: DeviceTextDto })
  partName!: DeviceText;

  @ApiProperty({ description: 'The `key` of the action that was repeated' })
  action!: string;

  @ApiProperty({ type: DeviceTextDto, description: 'Of the action' })
  name!: DeviceText;

  @ApiProperty({ enum: DEVICE_ACTION_OUTCOMES, enumName: 'DeviceActionOutcome' })
  outcome!: DeviceActionOutcome;
}

export class DeviceLastRestoreDto {
  @ApiProperty({ format: 'date-time', type: String })
  at!: string;

  @ApiProperty({ type: DeviceRestoreResultDto, isArray: true })
  results!: DeviceRestoreResultDto[];
}

export class DeviceInterruptionDto {
  @ApiProperty({ description: 'The device has an action that can be restored; without one there is nothing to choose' })
  isRestorable!: boolean;

  @ApiProperty({ enum: DEVICE_INTERRUPTION_MODES, enumName: 'DeviceInterruptionMode', description: MODE })
  mode!: DeviceInterruptionMode;

  @ApiProperty({ type: RememberedDeviceStateDto, isArray: true, description: 'What flows set last' })
  states!: RememberedDeviceStateDto[];

  @ApiProperty({
    type: DeviceLastRestoreDto,
    nullable: true,
    description: 'When something was last sent, and the result',
  })
  lastRestore!: DeviceLastRestoreDto | null;
}
