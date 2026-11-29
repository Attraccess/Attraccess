import type { MqttServerRecord } from '@attraccess/application-models';
import { Injectable } from '@nestjs/common';

/** Throws when the server must not be saved with these values; the error answers the request. */
export type MqttServerUpdateCheck = (next: MqttServerRecord) => Promise<void>;

/** What other parts of the application require of a server's connection settings before an edit is saved. */
@Injectable()
export class MqttServerUpdateChecks {
  private readonly checks: MqttServerUpdateCheck[] = [];

  register(check: MqttServerUpdateCheck): void {
    this.checks.push(check);
  }

  async assertAllowed(next: MqttServerRecord): Promise<void> {
    for (const check of this.checks) await check(next);
  }
}
