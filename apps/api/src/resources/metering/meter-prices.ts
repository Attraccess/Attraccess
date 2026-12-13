import { Inject, Injectable } from '@nestjs/common';
import { METERING_STORE, MeteringStore } from './metering-store.port';

/**
 * What the active meters of a resource cost, without their readings.
 *
 * It is its own class, next to `ResourceMeteringService`, because that service is close to the file size limit.
 */
@Injectable()
export class MeterPrices {
  constructor(@Inject(METERING_STORE) private readonly store: MeteringStore) {}

  async list(resourceId: number): Promise<{ name: string; creditsPerUnit: number }[]> {
    return (await this.store.listMeters(resourceId)).map(({ name, creditsPerUnit }) => ({ name, creditsPerUnit }));
  }
}
