import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

const PORT_MESSAGE = 'The management port must be a whole number from 1 to 65535.';

/** Body of PUT /rabbitmq/settings/:mqttServerId. Null or omitted: the default port. */
export class UpdateRabbitmqServerSettingsDto {
  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1, maximum: 65535 })
  @IsOptional()
  @IsInt({ message: PORT_MESSAGE })
  @Min(1, { message: PORT_MESSAGE })
  @Max(65535, { message: PORT_MESSAGE })
  managementPort?: number | null;
}
