// Request bodies of the user endpoints, checked by the host's global ValidationPipe before anything is written to the
// broker.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsObject, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';

const pattern = (right: string) => ({
  type: String,
  description: `RabbitMQ permission regex. Omitted or empty: no ${right} permission, also when the user had one`,
});

/** Permissions of one user on one vhost. They replace the saved ones. */
export class RabbitmqPermissionDto {
  @ApiProperty({ type: String, maxLength: 255 })
  @IsString({ message: 'vhost is required' })
  @Matches(/\S/, { message: 'vhost must not be empty' })
  @MaxLength(255)
  vhost!: string;

  @ApiPropertyOptional(pattern('configure'))
  @IsOptional()
  @IsString()
  configure?: string;

  @ApiPropertyOptional(pattern('write'))
  @IsOptional()
  @IsString()
  write?: string;

  @ApiPropertyOptional(pattern('read'))
  @IsOptional()
  @IsString()
  read?: string;
}

/**
 * Body of PUT /rabbitmq/users/:mqttServerId/:username (create or update).
 * - `password` is required when the user does not exist yet; on update an absent or empty password keeps the current
 *   one (we re-send the stored hash).
 * - `tags` replaces the user's tags (empty array = no tags).
 * - `permissions`, when present, is applied per vhost after the user upsert.
 */
export class UpsertRabbitmqUserDto {
  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  password?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ type: [RabbitmqPermissionDto] })
  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => RabbitmqPermissionDto)
  permissions?: RabbitmqPermissionDto[];
}
