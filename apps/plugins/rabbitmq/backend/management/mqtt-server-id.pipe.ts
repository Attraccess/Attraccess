import {
  BadRequestException,
  Injectable,
  ParseIntPipe,
  type ArgumentMetadata,
  type PipeTransform,
} from '@nestjs/common';

/** The largest id a PostgreSQL `integer` (serial) column holds; the core and this plugin store MQTT server ids so. */
export const MAX_MQTT_SERVER_ID = 2_147_483_647;

/**
 * Parses the `:mqttServerId` route parameter and answers 400 for an id outside 1..2147483647, which no MQTT server can
 * have: PostgreSQL would otherwise refuse the lookup with an out-of-range error and the request end in a 500.
 */
@Injectable()
export class ParseMqttServerIdPipe implements PipeTransform<string, Promise<number>> {
  private readonly parseInt = new ParseIntPipe();

  async transform(value: string, metadata: ArgumentMetadata): Promise<number> {
    const id = await this.parseInt.transform(value, metadata);
    if (id < 1 || id > MAX_MQTT_SERVER_ID) {
      throw new BadRequestException(`The MQTT server id must be a whole number from 1 to ${MAX_MQTT_SERVER_ID}.`);
    }
    return id;
  }
}
