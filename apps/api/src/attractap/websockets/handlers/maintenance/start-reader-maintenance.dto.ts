import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { MAX_DATABASE_ID } from './reader-maintenance';

/** START_MAINTENANCE as a reader sends it. Everything is optional: "start now" needs no input. */
export class StartReaderMaintenanceDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string | null;

  /** How long it is expected to take. The server calculates the end, so a reader needs no clock. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(366 * 24 * 60)
  expectedDurationMinutes?: number | null;

  /** The problem report the maintenance is started from. It is resolved by it. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_DATABASE_ID)
  reportId?: number | null;
}
