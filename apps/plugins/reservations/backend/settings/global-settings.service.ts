import { Injectable } from '@nestjs/common';
import { serverTimeZone } from '../time/zone';

/**
 * Plugin-wide settings. The instance has one time zone, the server's (`TZ`, UTC when unset). It drives bookable
 * hours, the step grid, texts and iCal. A zone saved by an older version of the plugin is ignored.
 */
@Injectable()
export class GlobalSettingsService {
  /** The zone of the server process; only tests replace it, because a test cannot change `TZ`. */
  zoneOfServer: () => string = () => serverTimeZone();

  getTimezone(): Promise<string> {
    return Promise.resolve(this.zoneOfServer());
  }

  async getGlobal(): Promise<{ timezone: string }> {
    return { timezone: await this.getTimezone() };
  }
}
