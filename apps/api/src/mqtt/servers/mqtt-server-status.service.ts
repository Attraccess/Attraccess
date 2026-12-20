import { Inject, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ClusterService } from '../../cluster/cluster.service';
import { MqttClientService } from '../mqtt-client.service';
import { mergeConnectionStates, NOT_IN_USE, type MqttConnectionState } from '../mqtt-connection-state';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../mqtt-server-store.port';
import type { MqttServerConnectionStatusDto } from './dtos/mqtt-server-status.dto';

/** The cluster bus request one instance answers with the servers it holds a connection or attempt for. */
export const MQTT_STATES_REQUEST = 'mqtt.connection-states';
/** An instance that is slow to answer is left out of the answer. */
export const MQTT_STATES_TIMEOUT_MS = 1_500;

type InstanceStates = Record<string, MqttConnectionState>;

/** The live state of every MQTT server over the API instances: the worst state wins. */
@Injectable()
export class MqttServerStatusService implements OnModuleInit {
  private readonly logger = new Logger(MqttServerStatusService.name);
  private readonly cluster: ClusterService;

  constructor(
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
    private readonly client: MqttClientService,
    @Optional() cluster?: ClusterService,
  ) {
    this.cluster = cluster ?? ClusterService.local();
  }

  onModuleInit(): void {
    this.cluster.bus.handle(MQTT_STATES_REQUEST, () => this.client.connectionStatesInUse());
  }

  async statuses(): Promise<Record<string, MqttServerConnectionStatusDto>> {
    const [servers, answers] = await Promise.all([this.servers.listServers(), this.askInstances()]);
    const result: Record<string, MqttServerConnectionStatusDto> = {};
    for (const { id } of servers) {
      const states = answers.map((answer) => answer[id] ?? NOT_IN_USE);
      result[String(id)] = mergeConnectionStates(states);
    }
    return result;
  }

  private async askInstances(): Promise<InstanceStates[]> {
    const instances = await this.cluster.instances.live();
    const answers = await Promise.all(
      instances.map(async (instanceId) => {
        try {
          return await this.cluster.bus.request<InstanceStates>(
            instanceId,
            MQTT_STATES_REQUEST,
            null,
            MQTT_STATES_TIMEOUT_MS,
          );
        } catch (error) {
          this.logger.warn(`No MQTT connection states from instance ${instanceId}: ${(error as Error)?.message}`);
          return null;
        }
      }),
    );
    return answers.filter((answer): answer is InstanceStates => answer !== null);
  }
}
