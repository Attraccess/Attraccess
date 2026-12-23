import type { MqttServerRecord } from '@attraccess/application-models';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { instanceNameOf } from '../cluster/cluster-instances';
import { ClusterService } from '../cluster/cluster.service';

export type MqttClientIdSettings = Pick<
  MqttServerRecord,
  'clientIdMode' | 'clientId' | 'clientIdNamePosition' | 'clientIdsByServer'
>;

/** 23 characters, the longest client ID every MQTT 3.1.1 broker accepts. */
export const randomClientId = (): string => `attraccess-${randomBytes(6).toString('hex')}`;

/**
 * The client ID this API instance connects to a broker with (ATT-1675). A broker keeps one connection per ID and
 * closes the older one, so without a configured ID every instance needs one of its own.
 */
@Injectable()
export class MqttClientIds {
  private readonly logger = new Logger(MqttClientIds.name);
  /** The automatic IDs of this process by MQTT server: a reconnect uses the same one, a restart a new one. */
  private readonly automatic = new Map<number, string>();
  /** This instance's name, as `ATTRACCESS_INSTANCE_NAME` sets it. */
  readonly instanceName: string;

  constructor(@Optional() private readonly cluster: ClusterService = ClusterService.local()) {
    this.instanceName = instanceNameOf(cluster.instanceId);
  }

  forServer(server: MqttClientIdSettings & Pick<MqttServerRecord, 'id'>): string {
    return this.configured(server) ?? this.automaticFor(server.id);
  }

  /** For settings that may not be saved yet; `serverId` is the saved server they belong to, if there is one. */
  forSettings(settings: MqttClientIdSettings, serverId?: number): string {
    return this.configured(settings) ?? (serverId === undefined ? randomClientId() : this.automaticFor(serverId));
  }

  /** The names of the API instances running now, each once, this one first; only this one when Valkey is down. */
  async runningInstanceNames(): Promise<string[]> {
    const ids = await this.cluster.instances.live().catch((error: Error) => {
      this.logger.warn(`Cannot list the API instances: ${error.message}`);
      return [];
    });
    const names = ids.map(instanceNameOf);
    return [...new Set([this.instanceName, ...names.sort()])];
  }

  private configured({
    clientIdMode,
    clientId,
    clientIdNamePosition,
    clientIdsByServer,
  }: MqttClientIdSettings): string | null {
    switch (clientIdMode) {
      case 'shared':
        return clientId || null;
      case 'per_server':
        return clientIdsByServer.find(({ serverName }) => serverName === this.instanceName)?.clientId ?? null;
      case 'with_server_name':
        if (!clientId) return null;
        return clientIdNamePosition === 'before'
          ? `${this.instanceName}-${clientId}`
          : `${clientId}-${this.instanceName}`;
      case 'automatic':
        return null;
    }
  }

  private automaticFor(serverId: number): string {
    const id = this.automatic.get(serverId) ?? randomClientId();
    this.automatic.set(serverId, id);
    return id;
  }
}
