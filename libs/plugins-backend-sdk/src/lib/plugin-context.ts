import { LoggerService, Type } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { MqttCredentialProvisioningHostProvider } from './mqtt-credential-provisioning';
import type { PluginAuditContext } from './plugin-audit';
import type { PluginReaderUiApi, PluginStartBlockedApi } from './reader-ui';
import type { PluginNotificationsContext } from './plugin-notifications';
import type { PluginResourceAccessContext } from './plugin-resource-access';
import type { PluginHostDataContext } from './plugin-host-data';
import type { PluginPersistenceContext } from './plugin-persistence';
import type { PluginDevicesContext } from './plugin-devices';
import type { PluginStorageContext } from './plugin-storage';
import type { PluginLiveUpdatesContext } from './plugin-live-updates';
import type { PluginLicenseContext } from './plugin-license';
import type { PluginBleContext } from './plugin-ble';
import type { PluginCardsContext } from './plugin-cards';
import type { PluginReadersContext } from './plugin-readers';
import type { PluginResourceHealthContext } from './plugin-resource-health';
import type { PluginScadaContext } from './plugin-scada';
import { SystemEvent, SystemEventHandler, SystemEventPayload, SystemEventSubscription } from './plugin.interface';
/**
 * DI token under which the host registers its MqttServerHostProvider
 * implementation. The plugin context resolves the provider through this token;
 * plugins never reference it directly — they call getMqttServerConfig instead.
 */
export const MQTT_SERVER_HOST_PROVIDER = Symbol.for('attraccess.plugin.mqttServerHostProvider');

/**
 * Connection configuration for a single MQTT server, including its resolved
 * (decrypted) credentials. A generic, broker-agnostic shape carrying only the
 * fields a plugin needs to open a connection or call a server's management API.
 */
export interface MqttServerConnectionConfig {
  readonly id: number;
  readonly name: string;
  readonly host: string;
  readonly port: number;
  readonly useTls: boolean;
  /** PEM trust anchors for private PKI. Omitted by older hosts. */
  readonly caCert?: string | null;
  /** Integrations requiring authenticated TLS must reject this setting. */
  readonly tlsInsecure?: boolean;
  readonly tlsServername?: string | null;
  readonly username: string | null;
  /** Resolved (decrypted) password. Only ever provided to permitted plugins. */
  readonly password: string | null;
  readonly clientId: string | null;
}

/**
 * Host-side provider that resolves an MQTT server's connection config. The core
 * application implements this — all credential decryption stays core-side — and
 * registers it under MQTT_SERVER_HOST_PROVIDER. Plugins reach it only through
 * PluginContext.getMqttServerConfig, gated by the ACCESS_MQTT_SERVERS permission.
 */
export interface MqttServerHostProvider {
  getServerConfig(serverId: number): Promise<MqttServerConnectionConfig | null>;
}

/** A message delivered to a plugin's MQTT subscription. */
export interface PluginMqttMessage {
  readonly serverId: number;
  readonly topic: string;
  readonly payload: Buffer;
  /**
   * The broker replayed this message because it keeps it: it is not news. Only set by hosts from 2.1.0-beta.0; a
   * message without it may be either.
   */
  readonly retained?: boolean;
}

/** Handle returned from an MQTT subscription. */
export interface PluginMqttSubscription {
  unsubscribe(): void;
}

export interface PluginMqttClient {
  /**
   * Subscribe through the host's shared MQTT connection. MQTT wildcards `+`
   * and `#` are supported. Resolves after the broker acknowledges the
   * subscription. Handlers run serially; each subscription buffers up to 100
   * messages and drops new messages while full. The returned handle detaches
   * the handler.
   */
  subscribe(
    serverId: number,
    topicFilter: string,
    handler: (message: PluginMqttMessage) => void | Promise<void>,
  ): Promise<PluginMqttSubscription>;

  /**
   * Publish through the host's shared MQTT connection. Rejects after a bounded time. An error named
   * `MqttAcknowledgementTimeoutError` means the broker did not answer in time: the message may have been sent, so never
   * treat it as not delivered. Any other error, such as `MqttConnectionTimeoutError`, means it was not sent.
   */
  publish(
    serverId: number,
    topic: string,
    payload: string | Buffer,
    options?: { qos?: 0 | 1 | 2; retain?: boolean },
  ): Promise<void>;

  /** Reconnect using current configured settings and restore shared topic
   * registrations. Optional for compatibility with older host runtimes.
   */
  refreshConnection?(serverId: number): Promise<void>;

  /**
   * Tells when the shared connection to a server is made or lost, from now on (not the current state). The listener is
   * removed by the returned handle and when the plugin stops. Optional for compatibility with older host runtimes.
   */
  onConnection?(serverId: number, listener: (connected: boolean) => void): () => void;
}

/**
 * DI token under which a plugin's own services can inject the PluginContext.
 * The host publishes the context as a module-scoped provider with this token.
 */
export const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

/**
 * Subset of the host manifest exposed to a plugin at runtime. The host's
 * LoadedPluginManifest structurally satisfies this shape.
 */
export interface PluginManifestInfo {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly pluginDirectory: string;
}

/** Host flow functionality available to plugins with the TRIGGER_FLOWS permission. */
export interface PluginFlowsContext {
  /**
   * Starts a flow from every persisted trigger node of nodeType whose saved
   * configuration matches the supplied external event.
   */
  trigger(
    nodeType: string,
    matches: (config: Record<string, unknown>, nodeId: string) => boolean,
    payload: object,
  ): Promise<void>;
}

/** Host-managed encryption for secret material owned by this plugin. */
export interface PluginSecretsContext {
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

/**
 * Curated facade handed to a backend plugin at load time. It is the single,
 * versioned seam between plugin code and the host application. Adding a field is
 * a minor SDK bump; removing/changing one is a major bump.
 */
export interface PluginContext {
  /**
   * Version of the running Attraccess host (the one plugin compatibility is checked against). Optional for hosts
   * predating this field, so a plugin that needs it must handle its absence.
   */
  readonly hostVersion?: string;
  /** Shared authenticated UI transport. Optional for hosts predating this capability. */
  readonly liveUpdates?: PluginLiveUpdatesContext;
  /** Optional for compatibility with hosts predating generic plugin audit support. */
  readonly audit?: PluginAuditContext;
  /** Reader UI helpers. Guarded getter: throws PluginPermissionError without READER_UI. */
  readonly readerUi?: PluginReaderUiApi;
  /**
   * BLE transport through administrator-approved Attractap readers. Guarded getter: throws PluginPermissionError
   * without BLE_TRANSPORT. Optional so plugins still type-check against hosts predating it.
   */
  readonly ble?: PluginBleContext;
  /**
   * Card authentication over the plugin's own NFC devices. Guarded getter: throws PluginPermissionError without
   * CARD_AUTHENTICATION. Optional so plugins still type-check against hosts predating it.
   */
  readonly cards?: PluginCardsContext;
  /**
   * The plugin's own card readers. Guarded getter: throws PluginPermissionError without READER_DEVICES. Optional so
   * plugins still type-check against hosts predating it.
   */
  readonly readers?: PluginReadersContext;
  /**
   * The plugin's own resource health entries. Guarded getter: throws PluginPermissionError without
   * REPORT_RESOURCE_HEALTH. Optional so plugins still type-check against hosts predating it.
   */
  readonly resourceHealth?: PluginResourceHealthContext;
  /**
   * The plugin's own metrics in the SCADA feed. Guarded getter: throws PluginPermissionError without
   * PUBLISH_SCADA_DATA. Optional so plugins still type-check against hosts predating it.
   */
  readonly scada?: PluginScadaContext;
  /** This plugin's own manifest (name, version, directory, id). */
  readonly manifest: PluginManifestInfo;

  /** Shared application event bus — the same EventEmitter2 instance the host uses. */
  readonly events: EventEmitter2;

  /** Scoped logger, prefixed with the plugin name. */
  readonly logger: LoggerService;

  /** Shared MQTT connection access. Requires ACCESS_MQTT_SERVERS. */
  readonly mqtt: PluginMqttClient;

  /**
   * Escape hatch to resolve an arbitrary host provider by token. Privileged:
   * this is where a future capability/permission gate is enforced.
   */
  get<T>(token: Type<T> | string | symbol): T;

  /**
   * Subscribe to a typed host SystemEvent. The handler is invoked with the
   * event's payload whenever a domain service emits it. Requires the
   * LISTEN_EVENTS permission. Returns a handle to detach the handler.
   */
  onEvent<E extends SystemEvent>(event: E, handler: SystemEventHandler<E>): SystemEventSubscription;

  /**
   * Emit a typed host SystemEvent onto the shared bus. Requires the
   * EMIT_EVENTS permission. The payload is type-checked against the event.
   */
  emitEvent<E extends SystemEvent>(event: E, payload: SystemEventPayload[E]): void;

  /**
   * Resolve an MQTT server's connection configuration, including its resolved
   * (decrypted) credentials. Requires the ACCESS_MQTT_SERVERS permission.
   * Returns null when no server with the given id exists. The host performs all
   * credential decryption; the plugin only ever receives the mapped config — it
   * stays broker-agnostic (no broker-vendor awareness).
   */
  getMqttServerConfig(serverId: number): Promise<MqttServerConnectionConfig | null>;

  /** Discover and use the host-selected broker credential provider. Requires ACCESS_MQTT_SERVERS. */
  getMqttCredentialProvisioning(): MqttCredentialProvisioningHostProvider;

  /** Start matching flows from a plugin-declared trigger node. Requires TRIGGER_FLOWS. */
  readonly flows: PluginFlowsContext;

  /** Encrypt and decrypt this plugin's secret material. Requires MANAGE_SECRETS. */
  readonly secrets: PluginSecretsContext;

  /** Notify users under plugin-declared categories. Requires SEND_NOTIFICATIONS. */
  readonly notifications: PluginNotificationsContext;

  /** Tells the host UI that this plugin's `startBlockedQuery` answer changed. Requires ACCESS_HOOKS. */
  readonly startBlocked: PluginStartBlockedApi;

  /** Read-only authorization, maintenance and session queries. Requires ACCESS_RESOURCES. */
  readonly resourceAccess: PluginResourceAccessContext;

  /**
   * Atomic transactions with a post-commit hook. A transaction scope joins `storage` and host port calls into one
   * unit. Requires PLUGIN_STORAGE.
   */
  readonly persistence: PluginPersistenceContext;

  /** Record port for the plugin's own declared tables. Requires PLUGIN_STORAGE. See `plugin-storage.ts`. */
  readonly storage: PluginStorageContext;

  /**
   * Read-only lookups of host data (resources, users, settings, flow nodes) as neutral models. Each group has its own
   * permission (ACCESS_RESOURCES, READ_USERS, READ_SETTINGS, TRIGGER_FLOWS).
   */
  readonly hostData: PluginHostDataContext;

  /**
   * Query the license at runtime (see {@link PluginLicenseContext}). Needs no permission. Optional because hosts
   * older than the plugin license support do not provide it; check before use when the plugin supports them.
   */
  readonly license?: PluginLicenseContext;

  /** Offers the plugin's devices to flows, the Devices page and the resource page. Needs no permission. */
  readonly devices: PluginDevicesContext;
}

export { PluginBackendModule } from './plugin-backend-module';
