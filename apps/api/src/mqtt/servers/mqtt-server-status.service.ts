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
/** How long one answer serves every caller: several open list pages cost one round over the instances. */
export const MQTT_STATUS_CACHE_MS = 2_000;
/** The key under which a failing instance list is logged once, like a silent instance. */
const INSTANCE_LIST = 'the instance list';

type InstanceStates = Record<string, MqttConnectionState>;
type Statuses = Record<string, MqttServerConnectionStatusDto>;

/** An instance of an older version during a rolling upgrade does not know the request yet. */
function isUnknownRequest(error: unknown): boolean {
  return (error as Error | undefined)?.message?.startsWith('No handler for cluster request') === true;
}

/** The live state of every MQTT server over the API instances: the worst state wins. */
@Injectable()
export class MqttServerStatusService implements OnModuleInit {
  private readonly logger = new Logger(MqttServerStatusService.name);
  private readonly cluster: ClusterService;
  private inFlight: Promise<Statuses> | null = null;
  private cached: { at: number; statuses: Statuses } | null = null;
  /** Instances (and the instance list) whose failure was logged; logged again only after they answered once. */
  private readonly failing = new Set<string>();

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

  /** Callers at the same time share one round over the instances, and its answer for a moment after. */
  async statuses(): Promise<Statuses> {
    if (this.cached && Date.now() - this.cached.at < MQTT_STATUS_CACHE_MS) return this.cached.statuses;
    this.inFlight ??= this.collect()
      .then((statuses) => {
        this.cached = { at: Date.now(), statuses };
        return statuses;
      })
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  }

  private async collect(): Promise<Statuses> {
    const [servers, answers] = await Promise.all([this.servers.listServers(), this.askInstances()]);
    const result: Statuses = {};
    for (const { id } of servers) {
      const states = answers.map((answer) => answer[id] ?? NOT_IN_USE);
      result[String(id)] = mergeConnectionStates(states);
    }
    return result;
  }

  /** Without the instance list (Valkey down) this instance answers alone. */
  private async liveInstances(): Promise<string[]> {
    try {
      const instances = await this.cluster.instances.live();
      this.answered(INSTANCE_LIST);
      return instances;
    } catch (error) {
      this.failed(INSTANCE_LIST, 'Cannot list the API instances, showing the MQTT connections of this one only', error);
      return [this.cluster.instanceId];
    }
  }

  private async askInstances(): Promise<InstanceStates[]> {
    const instances = await this.liveInstances();
    // Instances that left are forgotten, so one that comes back under the same id is logged again.
    for (const id of this.failing) if (id !== INSTANCE_LIST && !instances.includes(id)) this.failing.delete(id);
    const answers = await Promise.all(
      instances.map(async (instanceId) => {
        try {
          const states = await this.cluster.bus.request<InstanceStates>(
            instanceId,
            MQTT_STATES_REQUEST,
            null,
            MQTT_STATES_TIMEOUT_MS,
          );
          this.answered(instanceId);
          return states;
        } catch (error) {
          if (!isUnknownRequest(error))
            this.failed(instanceId, `No MQTT connection states from instance ${instanceId}`, error);
          return null;
        }
      }),
    );
    return answers.filter((answer): answer is InstanceStates => answer !== null);
  }

  private failed(key: string, message: string, error: unknown): void {
    if (this.failing.has(key)) return;
    this.failing.add(key);
    this.logger.warn(`${message}: ${(error as Error | undefined)?.message ?? String(error)}`);
  }

  private answered(key: string): void {
    if (this.failing.delete(key))
      this.logger.log(`${key === INSTANCE_LIST ? 'The instance list' : `Instance ${key}`} answers again`);
  }
}
