// Request bodies of the Zigbee endpoints. The host's global ValidationPipe checks them; the limits on the part map
// live in link.ts, which also reads stored links.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, IsOptional, Matches } from 'class-validator';
import { IEEE } from './link';

export class ShellyZigbeeLinkDto {
  /** IEEE address of the Zigbee device the Shelly became. */
  @ApiProperty({ type: String, example: '0x00124b0022a1b2c3' })
  @Matches(IEEE, { message: 'deviceId has to be a Zigbee address' })
  deviceId!: string;

  /** Part keys of the Shelly to those of the Zigbee device. */
  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } })
  @IsOptional()
  @IsObject({ message: 'parts must be an object' })
  parts?: Record<string, string>;
}
