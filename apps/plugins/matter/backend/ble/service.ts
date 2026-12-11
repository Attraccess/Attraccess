import { BLE_ATTACH_TIMEOUT_MS, type CarrierReason } from '@attraccess/matter-contract';
import type { PluginBleContext, PluginBleReader, PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  type OnModuleDestroy,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { startWith, type Observable } from 'rxjs';
import type { SidecarConnection } from '../client/connection';
import { MatterConnectionService } from '../connection/connection.service';
import type { BluetoothStartInput, RelayAnswer } from '../commissioning/schemas';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { webSocketBleChannels, type BleChannelFactory, type BleSidecarChannel } from './channel';
import { BrowserRelay, type RelayDownstream } from './browser-relay';
import { CarrierFailure, FailedCarrier, carrierReasonOf, type GattCarrier } from './carrier';
import { ReaderGattCarrier } from './reader-carrier';
import { MATTER_BLE_PROFILE, MATTER_BLE_SESSION_MS, matterDeviceOf, type MatterBleDevice } from './service-data';

/** Nest token for a replacement sidecar BLE channel (tests). */
export const MATTER_BLE_CHANNELS = Symbol('MATTER_BLE_CHANNELS');

/** How long one reader scan runs. Bounded by the BLE transport's own 15 s maximum. */
export const MATTER_SCAN_MS = 10_000;
/**
 * How long the tab has to subscribe to its relay. Well inside the sidecar's own attach window, so a tab that never
 * subscribes ends here and the sidecar reports `browser_gone`, not its own attach timeout (`carrier_error`).
 */
export const BROWSER_READY_TIMEOUT_MS = BLE_ATTACH_TIMEOUT_MS - 10_000;

export type BleReaderView = { readerId: number; name: string; available: boolean };

type Active = {
  userId: number;
  carrier: GattCarrier;
  endpointId?: string;
  channel?: BleSidecarChannel;
  relay?: BrowserRelay;
};

/**
 * The plugin's Bluetooth carriers (ATT-1008). It owns the browser relays and the transient reader endpoints and opens
 * the one sidecar BLE channel that carries a session's GATT bytes. The sidecar runs BTP, PASE and the commissioning;
 * nothing here knows BTP or Matter's crypto, and no Wi-Fi credential ever reaches this class.
 */
@Injectable()
export class MatterBleService implements OnModuleDestroy {
  /** The BLE transport, or undefined on a host that does not offer it. */
  readonly #ble: PluginBleContext | undefined;
  readonly #active = new Map<string, Active>();
  /** Browser relays by unguessable relay id. */
  readonly #relays = new Map<string, BrowserRelay>();
  #profileRegistered = false;
  readonly #channels: BleChannelFactory;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Optional() @Inject(MATTER_BLE_CHANNELS) channels?: BleChannelFactory,
  ) {
    this.#channels = channels ?? webSocketBleChannels;
    this.#ble = context.ble;
    this.registerProfile();
  }

  /** Whether this host and plugin can carry Bluetooth commissioning at all. */
  get available(): boolean {
    return this.#ble !== undefined && this.#profileRegistered;
  }

  /** The readers the host offers this plugin (only those open for plugins); unavailable ones stay listed. */
  async listReaders(): Promise<BleReaderView[]> {
    const readers = await this.transport().listReaders();
    return readers.map((reader) => this.readerView(reader));
  }

  /** Logs a reader list that failed for an unexpected reason, by the error's name only: its message is not ours. */
  warnReaderListFailed(error: unknown): void {
    const name = error instanceof Error ? error.name : typeof error;
    this.context.logger.warn?.(`The readers open for plugins could not be listed (${name}).`);
  }

  /** Scans one reader for Matter commissionable advertisements, strongest first. */
  async scan(readerId: number): Promise<MatterBleDevice[]> {
    const found = await this.transport().scan(readerId, MATTER_BLE_PROFILE.id, { durationMs: MATTER_SCAN_MS });
    return found
      .map(matterDeviceOf)
      .filter((device): device is MatterBleDevice => device !== null)
      .sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999));
  }

  /** Creates the browser relay of a session: the tab subscribes to the relay topic and then says it is ready. */
  beginBrowser(sessionId: string, userId: number): string {
    this.transport();
    const relay = new BrowserRelay({ id: randomUUID(), sessionId, userId });
    this.#relays.set(relay.id, relay);
    this.#active.set(sessionId, { userId, carrier: relay, relay });
    void this.openWhenReady(sessionId, relay);
    return relay.id;
  }

  /**
   * Starts the carrier of a Bluetooth session. The browser gets its relay id; a reader session is opened here and its
   * endpoint exists only for this attempt. The sidecar is already waiting for the carrier when this runs.
   */
  async begin(sessionId: string, userId: number, input: BluetoothStartInput): Promise<{ relayId?: string }> {
    if (!this.available) throw new PluginBleUnavailableError();
    if (input.carrier === 'browser') return { relayId: this.beginBrowser(sessionId, userId) };
    const { address, addressType } = input.device;
    if (input.readerId === undefined || address === undefined || addressType === undefined) {
      throw new BadRequestException('A reader session needs the reader, the address and its type.');
    }
    await this.beginReader(sessionId, userId, { readerId: input.readerId, address, addressType });
    return {};
  }

  /** Creates the transient reader endpoint and session, then attaches its carrier. Always deleted afterwards. */
  async beginReader(
    sessionId: string,
    userId: number,
    input: { readerId: number; address: string; addressType: 'public' | 'random' },
  ): Promise<void> {
    const ble = this.transport();
    let endpointId: string | undefined;
    let carrier: GattCarrier;
    try {
      await this.deleteLeftoverEndpoints(ble);
      const endpoint = await ble.createEndpoint({
        readerId: input.readerId,
        address: input.address.toUpperCase(),
        addressType: input.addressType,
        profileId: MATTER_BLE_PROFILE.id,
        label: `Matter ${input.address}`,
      });
      endpointId = endpoint.id;
      const session = await ble.openSession(endpoint.id, { leaseMs: MATTER_BLE_SESSION_MS });
      carrier = new ReaderGattCarrier(session);
    } catch (error) {
      // The sidecar must still learn why: its BLE channel gets a carrier whose connect fails with this cause.
      carrier = new FailedCarrier(carrierReasonOf(error));
    }
    const active: Active = { userId, carrier, ...(endpointId === undefined ? {} : { endpointId }) };
    this.#active.set(sessionId, active);
    this.attach(sessionId, active);
  }

  /** Ends everything a session holds: the relay, the channel and the transient reader endpoint. */
  async end(sessionId: string): Promise<void> {
    const active = this.#active.get(sessionId);
    if (!active) return;
    this.#active.delete(sessionId);
    if (active.relay) {
      this.#relays.delete(active.relay.id);
      active.relay.release();
    }
    active.channel?.close();
    if (active.endpointId) {
      await this.transport()
        .deleteEndpoint(active.endpointId)
        .catch(() => undefined);
    }
  }

  /** The browser announced its subscription: the sidecar may now request GATT operations. */
  ready(relayId: string, userId: number): void {
    this.relay(relayId, userId).markReady();
  }

  heartbeat(relayId: string, userId: number): void {
    const relay = this.relay(relayId, userId);
    relay.touch();
  }

  /** One answer of the browser: a GATT result, a failure, an indication or the lost link. */
  answer(relayId: string, userId: number, answer: RelayAnswer): void {
    const relay = this.relay(relayId, userId);
    relay.touch();
    if (answer.type === 'indication') return relay.answer({ type: 'indication', value: answer.value });
    if (answer.type === 'result') {
      return relay.answer({
        type: 'result',
        id: answer.id,
        ...(answer.mtu === undefined ? {} : { mtu: answer.mtu }),
        ...(answer.value === undefined ? {} : { value: answer.value }),
      });
    }
    // The schema already turned an unknown cause into `browser_failed`.
    if (answer.type === 'failed') return relay.answer({ type: 'failed', id: answer.id, reason: answer.reason });
    relay.answer({ type: 'lost', reason: answer.reason });
  }

  /** The relay topic's downstream for one browser; `hello` comes first, so the tab knows it can answer. */
  downstream(relayId: string): { relay: BrowserRelay; topic: Observable<RelayDownstream> } {
    const relay = this.#relays.get(relayId);
    if (!relay) throw new NotFoundException('There is no Bluetooth relay with that id.');
    return { relay, topic: relay.topic.pipe(startWith({ type: 'hello' } as RelayDownstream)) };
  }

  relay(relayId: string, userId: number): BrowserRelay {
    const relay = this.#relays.get(relayId);
    if (!relay) throw new NotFoundException('There is no Bluetooth relay with that id.');
    if (relay.userId !== userId) throw new ForbiddenException('This Bluetooth relay belongs to another user.');
    return relay;
  }

  /** Ends every relay and channel and waits until the transient reader endpoints are deleted. */
  async onModuleDestroy(): Promise<void> {
    for (const relay of this.#relays.values()) relay.release();
    this.#relays.clear();
    const endpoints: string[] = [];
    for (const active of this.#active.values()) {
      active.channel?.close();
      if (active.endpointId) endpoints.push(active.endpointId);
    }
    this.#active.clear();
    const ble = this.#ble;
    if (!ble) return;
    await Promise.all(endpoints.map((id) => ble.deleteEndpoint(id).catch(() => undefined)));
  }

  /**
   * Deletes this plugin's commissioning endpoints that no running session of this process holds. The host persists
   * endpoints, so a crash or a kill between create and delete leaves one behind, and it would make every later attempt
   * on that device fail with `endpoint_conflict`. Deleting them is safe: this runs only after the sidecar admitted this
   * session through its global single-flight commissioning gate, and the plugin's endpoints are only ever created for a
   * commissioning. No other commissioning runs anywhere, also not from another API instance sharing the sidecar and
   * the endpoint store, so any endpoint not held here belongs to an attempt that already ended. A failing list or
   * delete never stops this attempt; `createEndpoint` reports a remaining conflict.
   */
  private async deleteLeftoverEndpoints(ble: PluginBleContext): Promise<void> {
    const held = new Set([...this.#active.values()].map((active) => active.endpointId));
    const endpoints = await ble.listEndpoints().catch(() => []);
    await Promise.all(
      endpoints
        .filter((endpoint) => endpoint.profileId === MATTER_BLE_PROFILE.id && !held.has(endpoint.id))
        .map((endpoint) => ble.deleteEndpoint(endpoint.id).catch(() => undefined)),
    );
  }

  private registerProfile(): void {
    if (!this.#ble || this.#profileRegistered) return;
    try {
      this.#ble.registerProfile(MATTER_BLE_PROFILE);
      this.#profileRegistered = true;
    } catch (error) {
      this.context.logger.warn?.(`The Matter Bluetooth profile could not be registered: ${(error as Error).message}`);
    }
  }

  private readerView(reader: PluginBleReader): BleReaderView {
    return { readerId: reader.readerId, name: reader.name, available: reader.available };
  }

  private transport(): PluginBleContext {
    this.registerProfile();
    if (!this.#ble || !this.#profileRegistered) {
      throw new PluginBleUnavailableError();
    }
    return this.#ble;
  }

  private async openWhenReady(sessionId: string, relay: BrowserRelay): Promise<void> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), BROWSER_READY_TIMEOUT_MS);
    timer.unref();
    let failure: CarrierReason | null = null;
    try {
      await relay.waitReady(abort.signal);
    } catch (error) {
      // The tab never subscribed (closed, reloaded, signed out right after the start): no heartbeat, or no ready in time.
      failure = error instanceof CarrierFailure ? error.reason : 'browser_gone';
      relay.end(failure);
    } finally {
      clearTimeout(timer);
    }
    const active = this.#active.get(sessionId);
    if (!active || active.carrier !== relay) return;
    // The sidecar is waiting for this session's carrier: it must learn the cause, not run into its own timeout.
    if (failure) active.carrier = new FailedCarrier(failure);
    this.attach(sessionId, active);
  }

  private attach(sessionId: string, active: Active): void {
    const target = this.connectionTarget();
    if (!target) {
      active.carrier.connect().catch(() => undefined);
      return;
    }
    const channel = this.#channels({
      target,
      sessionId,
      carrier: active.carrier,
      onEnded: () => void this.end(sessionId),
    });
    active.channel = channel;
    void channel.open().catch(() => {
      // The sidecar will report the session's failure; the endpoint and relay still go away here.
      void this.end(sessionId);
    });
  }

  private connectionTarget(): ReturnType<SidecarConnection['channelTarget']> {
    const connection = this.connectionService.connection;
    if (connection.status().state !== 'connected') return null;
    return connection.channelTarget();
  }
}

/** The host offers no BLE transport (older host, or `BLE_TRANSPORT` missing), or the profile was refused. */
export class PluginBleUnavailableError extends Error {
  constructor() {
    super('This Attraccess host does not offer the plugin BLE transport.');
    this.name = 'PluginBleUnavailableError';
  }
}
