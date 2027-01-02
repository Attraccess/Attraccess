// Printers as Attraccess devices: flows, the Devices page and the machine page use them through this.
import {
  MAIN_DEVICE_PART,
  unavailableReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceHealth,
  type DeviceObservation,
  type DeviceObserver,
  type DeviceProvider,
  type DeviceProviderRegistration,
  type DeviceReading,
  type DeviceReadRequest,
  type PluginContext,
} from '@attraccess/plugins-backend-sdk';
import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import type { Capability, PrinterCommand, PrinterSnapshot } from '../drivers/contract';
import { driverById } from '../drivers/registry';
import { MANAGE_PRINTERS } from '../permissions';
import { PrinterAdmin } from '../printers/admin.service';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import { PrinterCounters } from '../prints/counters';
import { PrintRecorder } from '../prints/recorder.service';
import type { PrinterRow } from '../storage';
import { describePrinter } from './describe';
import { allReadings, readingOf } from './readings';
import { deviceResult } from './reasons';

interface Observation {
  deviceId: string;
  observer: DeviceObserver;
  /** Serialises everything told to the observer. */
  queue: Promise<void>;
  released: boolean;
  started: boolean;
}

const faultCodes = (snapshot: PrinterSnapshot): string => snapshot.faults.map((fault) => fault.code).join();

@Injectable()
export class PrinterDeviceProvider implements DeviceProvider, OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  readonly name = '3D Printers';
  readonly permissions = {
    remove: [MANAGE_PRINTERS],
    rename: [MANAGE_PRINTERS],
    execute: [MANAGE_PRINTERS],
    read: [MANAGE_PRINTERS],
  };
  private registration: DeviceProviderRegistration | null = null;
  private readonly observations = new Set<Observation>();
  private readonly capabilities = new Map<number, ReadonlySet<Capability>>();
  private readonly since = new Map<number, { online: boolean; at: string }>();
  private stopListening: (() => void)[] = [];

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterAdmin) private readonly admin: PrinterAdmin,
    @Inject(PrinterCounters) private readonly counters: PrinterCounters,
    @Inject(PrintRecorder) private readonly recorder: PrintRecorder,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    const registration = this.context.devices.register(this);
    this.registration = registration;
    this.stopListening = [
      this.store.onChange((id) => {
        registration.changed();
        this.each(id, (observation) => this.tellDevice(observation));
      }),
      this.connections.subscribe(({ printerId, previous, snapshot }) => this.observed(printerId, previous, snapshot)),
      this.recorder.onChange((id) => this.each(id, (observation) => this.tellCounters(observation, id))),
      this.recorder.onEvent(({ printerId, occurrence }) =>
        this.each(printerId, (observation) => observation.observer.event(occurrence)),
      ),
    ];
  }

  onApplicationBootstrap(): void {
    this.registration?.setReady(true);
  }

  onModuleDestroy(): void {
    for (const stop of this.stopListening.splice(0)) stop();
    for (const observation of this.observations) observation.released = true;
    this.observations.clear();
    this.registration?.unregister();
    this.registration = null;
  }

  private idOf(deviceId: string): number | null {
    return /^\d{1,15}$/.test(deviceId) ? Number(deviceId) : null;
  }

  private each(printerId: number, tell: (observation: Observation) => void | Promise<void>): void {
    for (const observation of this.observations) {
      if (this.idOf(observation.deviceId) !== printerId) continue;
      observation.queue = observation.queue
        .then(async () => {
          if (!observation.released) await tell(observation);
        })
        .catch((error) => this.context.logger.warn?.(`Printer observation failed: ${error}`));
    }
  }

  private health(printerId: number, snapshot: PrinterSnapshot): DeviceHealth {
    let since = this.since.get(printerId);
    if (!since || since.online !== snapshot.online) {
      since = { online: snapshot.online, at: this.clock().toISOString() };
      this.since.set(printerId, since);
    }
    return snapshot.online
      ? { state: 'reachable', reason: null, since: since.at }
      : { state: 'unreachable', reason: 'device_unreachable', since: since.at };
  }

  private describeRow(printer: PrinterRow): DeviceDescription {
    const snapshot = this.connections.snapshot(printer.id);
    if (snapshot.online) this.capabilities.set(printer.id, snapshot.capabilities);
    return describePrinter(
      printer,
      snapshot,
      this.health(printer.id, snapshot),
      this.capabilities.get(printer.id) ?? null,
    );
  }

  private async row(deviceId: string): Promise<PrinterRow | null> {
    const id = this.idOf(deviceId);
    return id === null ? null : this.store.get(id);
  }

  async list(): Promise<DeviceDescription[]> {
    return (await this.store.list()).map((printer) => this.describeRow(printer));
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const printer = await this.row(deviceId);
    return printer && this.describeRow(printer);
  }

  private async sendSnapshot(observation: Observation): Promise<void> {
    const printer = await this.row(observation.deviceId);
    if (observation.released) return;
    if (!printer) return observation.observer.device(null);
    const snapshot = this.connections.snapshot(printer.id);
    observation.started = true;
    observation.observer.snapshot(
      this.describeRow(printer),
      allReadings(snapshot, await this.counters.of(printer), this.clock()),
    );
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    const observation: Observation = { deviceId, observer, queue: Promise.resolve(), released: false, started: false };
    this.observations.add(observation);
    observation.queue = this.sendSnapshot(observation).catch((error) =>
      this.context.logger.warn?.(`Printer could not be read: ${error}`),
    );
    return {
      release: () => {
        observation.released = true;
        this.observations.delete(observation);
      },
    };
  }

  private async tellDevice(observation: Observation): Promise<void> {
    const printer = await this.row(observation.deviceId);
    if (!printer) {
      observation.started = false;
      return observation.observer.device(null);
    }
    if (!observation.started) return this.sendSnapshot(observation);
    observation.observer.device(this.describeRow(printer));
  }

  private async tellCounters(observation: Observation, printerId: number): Promise<void> {
    const printer = await this.store.get(printerId);
    if (!printer || !observation.started) return;
    const counters = await this.counters.of(printer);
    const snapshot = this.connections.snapshot(printerId);
    observation.observer.readings(
      (['materialUsed', 'printHours'] as const).map((state) => ({
        part: MAIN_DEVICE_PART,
        state,
        reading: readingOf(state, snapshot, counters, this.clock()),
      })),
      { live: true },
    );
  }

  private observed(printerId: number, previous: PrinterSnapshot, snapshot: PrinterSnapshot): void {
    const wentOnline = !previous.online && snapshot.online;
    const raised = snapshot.faults.filter(
      (fault) => fault.severity !== 'info' && !previous.faults.some((known) => known.code === fault.code),
    );
    this.each(printerId, async (observation) => {
      const printer = await this.store.get(printerId);
      if (!printer || !observation.started) return;
      const observer = observation.observer;
      const counters = await this.counters.of(printer);
      if (previous.online !== snapshot.online) observer.health(this.health(printerId, snapshot));
      if (previous.online && !snapshot.online) {
        // Only the counters Attraccess keeps itself stay readable.
        observer.readings(allReadings(snapshot, counters, this.clock()), { live: false });
        // What the printer reported last is no longer a matter of attention.
        observer.device(this.describeRow(printer));
        return observer.interrupted('device_unreachable');
      }
      if (wentOnline) return this.sendSnapshot(observation);
      if (!snapshot.online) return;
      if (
        faultCodes(previous) !== faultCodes(snapshot) ||
        previous.controllable !== snapshot.controllable ||
        previous.capabilities.size !== snapshot.capabilities.size
      )
        observer.device(this.describeRow(printer));
      observer.readings(allReadings(snapshot, counters, this.clock()), { live: true });
      for (const fault of raised)
        observer.event({
          part: MAIN_DEVICE_PART,
          event: 'errorRaised',
          id: `error:${printerId}:${fault.code}:${Math.floor(this.clock().getTime() / 60_000)}`,
          observedAt: this.clock().toISOString(),
          data: { message: fault.text.en, code: fault.code, severity: fault.severity },
        });
    });
  }

  async read({ deviceId, state }: DeviceReadRequest): Promise<DeviceReading> {
    const printer = await this.row(deviceId);
    if (!printer) return unavailableReading('not_reported');
    // The counter must include everything the recorder was told so far.
    await this.recorder.idle(printer.id);
    const fresh = (await this.store.get(printer.id)) ?? printer;
    return readingOf(state, this.connections.snapshot(printer.id), await this.counters.of(fresh), this.clock());
  }

  async execute({ deviceId, part, action, arguments: args }: DeviceActionRequest): Promise<DeviceActionResult> {
    const printer = await this.row(deviceId);
    const command: PrinterCommand | null =
      action === 'pause' || action === 'resume' || action === 'cancel'
        ? { type: action }
        : action === 'light'
          ? { type: 'light', on: args['on'] === true }
          : action === 'start' && typeof args['path'] === 'string'
            ? { type: 'start', path: args['path'] }
            : null;
    if (!printer || part !== MAIN_DEVICE_PART || !command)
      return { outcome: 'refused', reason: !printer ? 'unknown_device' : 'unknown_command' };
    const connection = this.connections.connection(printer.id);
    const snapshot = connection?.snapshot();
    if (!connection || !snapshot?.online) return { outcome: 'unreachable', reason: 'device_unreachable' };
    if (!snapshot.controllable)
      return { outcome: 'refused', reason: driverById(printer.driver)?.statusOnlyHelp.en ?? null };
    return deviceResult(await connection.execute(command));
  }

  async remove(deviceId: string): Promise<void> {
    const id = this.idOf(deviceId);
    if (id !== null) await this.admin.remove(null, id);
  }

  async rename(deviceId: string, name: string): Promise<void> {
    const id = this.idOf(deviceId);
    if (id !== null) await this.admin.rename(null, id, name);
  }
}
