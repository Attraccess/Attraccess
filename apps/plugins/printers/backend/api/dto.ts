// Request bodies of the printer endpoints. The host's global ValidationPipe checks them. Value ranges a person can get
// wrong in a form (port, days, upload limit) are checked where they are used, with a text in both languages.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  Matches,
  ValidateIf,
} from 'class-validator';
import { COLOR_PATTERN, FILAMENTS } from '../../shared/filament/filaments';
import {
  AXES,
  DRY_CELSIUS,
  DRY_CELSIUS_HT,
  DRY_HOURS,
  EXTRUDE_LENGTHS,
  HEATERS,
  HEAT_LIMITS,
  MOVE_STEPS,
  type Axis,
  type Heater,
} from '../../shared/filament/limits';
import type { ControlAction, StartRequest } from '../control/control.service';
import { PrinterFailure } from '../control/failure';
import type { Operation } from '../control/operations';
import { MAX_FILAMENTS } from '../files/limits';
import type { PrinterInput, PrinterSettingsInput } from '../printers/admin.service';
import { NO_SESSION_ACTIONS } from '../storage';

const CONTROL_ACTIONS: readonly ControlAction[] = ['pause', 'resume', 'cancel', 'light'];
const MAX_TEXT = 255;
const MAX_SECRET = 500;
/** Largest id the database holds. */
const MAX_ID = 2_147_483_647;
const MAX_PLATE = 999;
const MAX_SLOT = 255;

/** May be left out, but not null: null stands for "none" only where a field says so. */
const Omittable = () => ValidateIf((_, value) => value !== undefined);

/** Address and credentials. Passwords are kept exactly as typed. */
export class PrinterInputDto implements PrinterInput {
  @ApiPropertyOptional({ type: String, description: 'Brand, as `GET /printers/setup` names it' })
  @Omittable()
  @IsString()
  @MaxLength(MAX_TEXT)
  driver?: string;

  @ApiPropertyOptional({ type: String })
  @Omittable()
  @IsString()
  @MaxLength(MAX_TEXT)
  name?: string;

  @ApiPropertyOptional({ type: String, description: 'Host name or IP address without scheme and port' })
  @Omittable()
  @IsString()
  @MaxLength(MAX_TEXT)
  host?: string;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Null: the usual port of the brand' })
  @IsOptional()
  @IsInt()
  port?: number | null;

  @ApiPropertyOptional({ type: String })
  @Omittable()
  @IsString()
  @MaxLength(MAX_TEXT)
  serial?: string;

  @ApiPropertyOptional({ type: String })
  @Omittable()
  @IsString()
  @MaxLength(MAX_TEXT)
  username?: string;

  @ApiPropertyOptional({ type: String, description: 'Blank keeps the stored one' })
  @Omittable()
  @IsString()
  @MaxLength(MAX_SECRET)
  accessCode?: string;

  @ApiPropertyOptional({ type: String, description: 'Blank keeps the stored one' })
  @Omittable()
  @IsString()
  @MaxLength(MAX_SECRET)
  apiKey?: string;

  @ApiPropertyOptional({ type: String, description: 'Blank keeps the stored one' })
  @Omittable()
  @IsString()
  @MaxLength(MAX_SECRET)
  password?: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'The certificate accepted from the test result' })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_TEXT)
  certificate?: string | null;
}

export class TestPrinterDto extends PrinterInputDto {
  @ApiPropertyOptional({ type: Number, description: 'A stored printer whose values fill the omitted fields' })
  @Omittable()
  @IsInt()
  @Min(1)
  @Max(MAX_ID)
  printerId?: number;
}

export class AuthorizeStartDto {
  @ApiProperty({ type: String })
  @IsString()
  @MaxLength(MAX_TEXT)
  driver!: string;

  @ApiProperty({ type: String })
  @IsString()
  @MaxLength(MAX_TEXT)
  host!: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  port?: number | null;
}

export class AuthorizePollDto extends AuthorizeStartDto {
  @ApiProperty({ type: String, description: 'From the answer to authorize/start' })
  @IsString()
  @MaxLength(MAX_SECRET)
  token!: string;
}

/** Omitted values stay as they are. */
export class PluginSettingsDto {
  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Days the history is kept; null keeps everything' })
  @IsOptional()
  @IsInt()
  retentionDays?: number | null;

  @ApiPropertyOptional({ type: Number })
  @Omittable()
  @IsInt()
  maxUploadMb?: number;
}

/** Omitted values stay as they are. */
export class PrinterSettingsDto implements PrinterSettingsInput {
  @ApiPropertyOptional({ type: Number, nullable: true, description: 'The resource; null takes the printer off it' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_ID)
  resourceId?: number | null;

  @ApiPropertyOptional({ type: Boolean })
  @Omittable()
  @IsBoolean()
  membersControl?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @Omittable()
  @IsBoolean()
  membersUpload?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @Omittable()
  @IsBoolean()
  membersCamera?: boolean;

  @ApiPropertyOptional({ type: String, enum: NO_SESSION_ACTIONS })
  @Omittable()
  @IsIn(NO_SESSION_ACTIONS)
  noSessionAction?: string;

  @ApiPropertyOptional({ type: Boolean })
  @Omittable()
  @IsBoolean()
  blockOnError?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @Omittable()
  @IsBoolean()
  blockOnOffline?: boolean;
}

export class PrinterCommandDto {
  @ApiProperty({ type: String, enum: CONTROL_ACTIONS })
  @IsIn(CONTROL_ACTIONS)
  action!: ControlAction;

  @ApiPropertyOptional({ type: Boolean, description: 'For `light`; omitted: the other state' })
  @Omittable()
  @IsBoolean()
  on?: boolean;
}

const OPERATIONS: readonly Operation['type'][] = [
  'load',
  'unload',
  'slot',
  'rfid',
  'dry',
  'dry-stop',
  'retry',
  'done',
  'abort',
  'extrude',
  'home',
  'move',
  'temperature',
];
const DISTANCES = [...new Set([...MOVE_STEPS, ...EXTRUDE_LENGTHS])].flatMap((step) => [step, -step]);
const MATERIAL_NAMES = FILAMENTS.map(({ name }) => name);

/** One command for filament, movement or temperature. Which fields belong to it depends on `action`. */
export class PrinterOperationDto {
  @ApiProperty({ type: String, enum: OPERATIONS })
  @IsIn(OPERATIONS)
  action!: Operation['type'];

  @ApiPropertyOptional({ type: Number, description: '`load` (left out on a printer without slots), `slot`, `rfid`' })
  @Omittable()
  @IsInt()
  @Min(0)
  @Max(MAX_SLOT)
  slot?: number;

  @ApiPropertyOptional({ type: String, enum: MATERIAL_NAMES, description: '`slot`' })
  @Omittable()
  @IsIn(MATERIAL_NAMES)
  material?: string;

  @ApiPropertyOptional({ type: String, description: '`slot`: `#rrggbb` in lower case' })
  @Omittable()
  @IsString()
  @Matches(COLOR_PATTERN)
  color?: string;

  @ApiPropertyOptional({ type: Number, description: '`dry`, `dry-stop`: the material changer' })
  @Omittable()
  @IsInt()
  @Min(0)
  @Max(MAX_SLOT)
  changer?: number;

  @ApiPropertyOptional({ type: Number, description: '`dry`' })
  @Omittable()
  @IsInt()
  @Min(DRY_HOURS.min)
  @Max(DRY_HOURS.max)
  hours?: number;

  @ApiPropertyOptional({ type: String, enum: AXES, description: '`move`' })
  @Omittable()
  @IsIn(AXES)
  axis?: Axis;

  @ApiPropertyOptional({
    type: Number,
    enum: DISTANCES,
    description: '`move`: +Z takes nozzle and bed apart, at most 10 mm along Z; `extrude`: negative pulls back',
  })
  @Omittable()
  @IsIn(DISTANCES)
  millimetres?: number;

  @ApiPropertyOptional({ type: String, enum: HEATERS, description: '`temperature`' })
  @Omittable()
  @IsIn(HEATERS)
  heater?: Heater;

  @ApiPropertyOptional({ type: Number, description: '`temperature` (0: off) and `dry`' })
  @Omittable()
  @IsInt()
  @Min(0)
  @Max(Math.max(HEAT_LIMITS.nozzle.max, HEAT_LIMITS.bed.max, DRY_CELSIUS.max, DRY_CELSIUS_HT))
  celsius?: number;
}

/** The command in the body; throws when a field of it is missing. */
export function operationOf(body: PrinterOperationDto): Operation {
  const need = <T>(value: T | undefined): T => {
    if (value === undefined) throw new PrinterFailure('operation_invalid');
    return value;
  };
  switch (body.action) {
    case 'load':
      return { type: 'load', slot: body.slot ?? null };
    case 'slot':
      return { type: 'slot', slot: need(body.slot), material: need(body.material), color: need(body.color) };
    case 'rfid':
      return { type: 'rfid', slot: need(body.slot) };
    case 'dry':
      return { type: 'dry', changer: need(body.changer), temperature: need(body.celsius), hours: need(body.hours) };
    case 'dry-stop':
      return { type: 'dry-stop', changer: need(body.changer) };
    case 'extrude':
      return { type: 'extrude', millimetres: need(body.millimetres) };
    case 'move':
      return { type: 'move', axis: need(body.axis), millimetres: need(body.millimetres) };
    case 'temperature':
      return { type: 'temperature', heater: need(body.heater), celsius: need(body.celsius) };
    default:
      return { type: body.action };
  }
}

export class StartPrintDto implements StartRequest {
  @ApiProperty({ type: Number })
  @IsInt()
  @Min(1)
  @Max(MAX_ID)
  fileId!: number;

  @ApiPropertyOptional({ type: Number, description: 'Omitted: the first plate' })
  @Omittable()
  @IsInt()
  @Min(1)
  @Max(MAX_PLATE)
  plate?: number;

  @ApiPropertyOptional({
    type: Number,
    isArray: true,
    description: 'Per filament of the file the printer slot, -1 when unused. Omitted: chosen when the match is clear',
  })
  @Omittable()
  @IsArray()
  @ArrayMaxSize(MAX_FILAMENTS)
  @IsInt({ each: true })
  @Min(-1, { each: true })
  @Max(MAX_SLOT, { each: true })
  materialMapping?: number[];

  @ApiProperty({ type: Boolean, description: 'The print bed is empty and clean' })
  @IsBoolean()
  bedConfirmed!: boolean;
}
