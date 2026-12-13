import type { MqttServerRecord } from '@attraccess/application-models';
import { Injectable } from '@nestjs/common';

/** Throws when the server must not be saved with these values; the error answers the request. */
export type MqttServerUpdateCheck = (next: MqttServerRecord) => Promise<void>;

/** Throws when the server must not be deleted; the error answers the request. */
export type MqttServerRemovalCheck = (server: MqttServerRecord) => Promise<void>;

/** What other parts of the application require of a server before an edit is saved or the server is deleted. */
@Injectable()
export class MqttServerUpdateChecks {
  private readonly checks: MqttServerUpdateCheck[] = [];
  private readonly removalChecks: MqttServerRemovalCheck[] = [];

  register(check: MqttServerUpdateCheck): void {
    this.checks.push(check);
  }

  async assertAllowed(next: MqttServerRecord): Promise<void> {
    for (const check of this.checks) await check(next);
  }

  registerRemoval(check: MqttServerRemovalCheck): void {
    this.removalChecks.push(check);
  }

  async assertRemovable(server: MqttServerRecord): Promise<void> {
    for (const check of this.removalChecks) await check(server);
  }
}
