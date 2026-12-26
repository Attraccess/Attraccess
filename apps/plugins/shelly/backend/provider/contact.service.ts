// Finds out how the registered Shellys are while nobody observes them: who answers at each address, what the device has
// and whether it can be used. It asks at the start, when somebody looks and the last answer is old, and again and again
// only for devices without a known hardware ID, since those cannot be used in flows yet.
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { ShellySessionService } from '../communication/session.service';
import { DeviceCredentialsService } from '../devices/credentials/service';
import { AddressClaims } from '../devices/discovery/address-claims';
import { ShellyProbeService } from '../devices/discovery/probe.service';
import { isUnknownAddress, OtherDeviceError } from '../devices/identity';
import { DeviceRegistryService, type IdentifiedDevice } from '../devices/registry/service';
import type { ShellyDevice } from '../devices/registry/storage';
import type { ProbeResult } from '../devices/types';
import { componentsOf, readComponents } from '../state/read-components';
import { ShellyZigbeeService, ZIGBEE_GENERATION } from '../zigbee/service';
import { problemOf } from './failures';
import { ShellyHealthBook } from './health';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');
const PROBE_TIMEOUT_MS = 3000;
const MAX_AGE_MS = 30_000;
const UNIDENTIFIED_INTERVAL_MS = 5 * 60_000;
const CONCURRENCY = 8;

const differs = (device: ShellyDevice, probe: ProbeResult): boolean =>
  (probe.hardwareId !== null && probe.hardwareId !== device.hardwareId) ||
  probe.generation !== device.generation ||
  probe.model !== device.model ||
  probe.authState !== device.authState ||
  device.lastProbeError !== null;

const firmwareOf = ({ raw }: ProbeResult): string | null => {
  const version = (raw as { ver?: unknown } | null)?.ver;
  return typeof version === 'string' ? version : null;
};

@Injectable()
export class ShellyContactService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly lastContact = new Map<number, number>();
  /** The firmware a device had when it was last asked for a Zigbee radio: an update can bring support for it. */
  private readonly radioAskedOf = new Map<number, string | null>();
  private readonly running = new Map<number, Promise<void>>();
  private readonly stopListening: () => void;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(ShellyProbeService) private readonly probe: ShellyProbeService,
    @Inject(DeviceCredentialsService) private readonly credentials: DeviceCredentialsService,
    @Inject(ShellySessionService) private readonly sessions: ShellySessionService,
    @Inject(ShellyHealthBook) private readonly health: ShellyHealthBook,
    @Inject(AddressClaims) private readonly claims: AddressClaims,
    @Inject(ShellyZigbeeService) private readonly zigbee: ShellyZigbeeService,
  ) {
    // Something else changed the record, such as a stored password: what was found out before says little now.
    this.stopListening = registry.onChange((id) => {
      if (!this.running.has(id)) this.lastContact.delete(id);
    });
  }

  onApplicationBootstrap(): void {
    void this.refresh();
    this.timer = setInterval(() => void this.refresh((device) => device.hardwareId === null), UNIDENTIFIED_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.stopListening();
    if (this.timer) clearInterval(this.timer);
  }

  /** Contacts the devices whose last answer is old, a few at a time. Never rejects. */
  async refresh(wanted: (device: ShellyDevice) => boolean = () => true): Promise<void> {
    try {
      const due = (await this.registry.list()).filter((device) => wanted(device) && this.isOld(device.id));
      const next = async (): Promise<void> => {
        for (let device = due.shift(); device; device = due.shift()) await this.contact(device);
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, next));
    } catch (error) {
      this.context.logger.warn?.(`The Shelly devices could not be looked up: ${String(error)}`);
    }
  }

  private isOld(id: number): boolean {
    return Date.now() - (this.lastContact.get(id) ?? 0) > MAX_AGE_MS;
  }

  /** Talks to one device, once however many ask at the same time. Never rejects. */
  contact(device: ShellyDevice): Promise<void> {
    const running = this.running.get(device.id);
    if (running) return running;
    const contact = this.talkTo(device)
      .catch((error) => {
        if (device.hardwareId === null) return;
        const { state, reason } = problemOf(error);
        this.health.set(device.hardwareId, state, reason);
      })
      .finally(() => {
        this.lastContact.set(device.id, Date.now());
        this.running.delete(device.id);
      });
    this.running.set(device.id, contact);
    return contact;
  }

  private async talkTo(device: ShellyDevice): Promise<void> {
    if (isUnknownAddress(device.ipAddress)) throw new OtherDeviceError(device.ipAddress);
    const probe = await this.probe.probe(device.ipAddress, PROBE_TIMEOUT_MS);
    if (device.hardwareId === null) {
      // Recording who it is may merge another record into this one, which gives that device this address.
      const known = await this.claims.contradicts({ ipAddress: device.ipAddress, result: probe });
      if (known) {
        await this.claims.report(known, device.ipAddress, device);
        return;
      }
    }
    const id = differs(device, probe) ? await this.record(device, probe) : device.id;
    const found = await this.registry.findIdentified(id);
    if (!found) return;
    const status = await this.credentials.withCredentials(found, (credentials) =>
      this.sessions.use(found, credentials, (session) => session.status()),
    );
    await this.learn(found, status);
    this.health.set(found.hardwareId, 'reachable');
    await this.askForRadio(found, firmwareOf(probe));
  }

  /** Whether the device page offers to switch to Zigbee. A "no" is asked again once per firmware (and start). */
  private async askForRadio(device: IdentifiedDevice, firmware: string | null): Promise<void> {
    if (device.zigbeeRadio === true || device.generation < ZIGBEE_GENERATION) return;
    if (device.zigbeeRadio === false && this.radioAskedOf.get(device.id) === firmware) return;
    try {
      await this.zigbee.config(device);
      this.radioAskedOf.set(device.id, firmware);
    } catch (error) {
      this.context.logger.warn?.(String(error));
    }
  }

  private record(device: ShellyDevice, { hardwareId, generation, model, authState }: ProbeResult): Promise<number> {
    const lastProbeAt = new Date().toISOString();
    return this.registry.updateProbe(device.id, {
      hardwareId,
      generation,
      model,
      authState,
      lastProbeAt,
      lastProbeError: null,
    });
  }

  /** Keeps what the status says the device has. */
  async learn(device: IdentifiedDevice, status: unknown): Promise<void> {
    const components = componentsOf(readComponents(device, status));
    if (JSON.stringify(components) === JSON.stringify(device.components)) return;
    await this.registry.saveComponents(device.id, components);
  }
}
