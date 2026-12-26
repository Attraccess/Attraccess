// Companion PCs and iPads as devices. A PC is known by its connection to this process: nothing is asked of it, it reports what
// happens on it and is told to lock or unlock. An iPad says whether it did (see `CompanionIpadLocks`).
import {
  MAIN_DEVICE_PART,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceObservation,
  type DeviceObserver,
  type DeviceProvider,
  type DeviceProviderRegistration,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { GONE } from '../../devices/errors';
import { DeviceProviderRegistry } from '../../devices/provider-registry.service';
import { CompanionDeviceManagementService } from '../companion-device-management.service';
import { COMPANION_DEVICE_STORE, type CompanionDeviceStore } from '../companion-device.port';
import { CompanionGatewayService, type CompanionSignal } from '../companion-gateway.service';
import { isIpad } from '../ipad';
import { CompanionIpadLocks } from '../ipad-locks.service';
import { COMPANION_PROVIDER, companionDescription, type CompanionIdentity } from './companion-description';
import { CompanionObservation } from './companion-observation';
import { CompanionPc } from './companion-pc';

/** After a start PCs need a moment to connect again; until then one that is missing is unknown, not unreachable. */
export const STARTUP_GRACE_MS = 60_000;

/** The PC's number; null for an ID this provider never gave. */
function pcIdOf(deviceId: string): number | null {
  const id = /^[1-9]\d{0,9}$/.test(deviceId) ? Number(deviceId) : null;
  return id !== null && id <= 2_147_483_647 ? id : null;
}

@Injectable()
export class CompanionDeviceProvider implements DeviceProvider, OnModuleInit, OnModuleDestroy {
  readonly name = 'Companion';
  /** As at `DELETE /companion-devices/:id`: the device page must not be a way around it. */
  readonly permissions = { remove: ['resources.delete'] } as const;
  private readonly pcs = new Map<number, CompanionPc>();
  private readonly observations = new Map<number, CompanionObservation>();
  private registration: DeviceProviderRegistration | null = null;
  private startedUp = false;
  private stop: () => void = () => undefined;

  constructor(
    @Inject(COMPANION_DEVICE_STORE) private readonly devices: CompanionDeviceStore,
    private readonly gateway: CompanionGatewayService,
    private readonly registry: DeviceProviderRegistry,
    private readonly management: CompanionDeviceManagementService,
    private readonly ipads: CompanionIpadLocks,
  ) {}

  onModuleInit(): void {
    const stopListening = this.gateway.onSignal((signal) => this.hear(signal));
    const timer = setTimeout(() => this.startupOver(), STARTUP_GRACE_MS);
    timer.unref?.();
    this.stop = () => {
      clearTimeout(timer);
      stopListening();
    };
    this.registration = this.registry.register(COMPANION_PROVIDER, this);
    this.registration.setReady(true);
  }

  onModuleDestroy(): void {
    this.stop();
    this.registration?.unregister();
  }

  async list(): Promise<DeviceDescription[]> {
    return (await this.devices.listDevices()).map((device) => this.describePc(device));
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const device = await this.find(deviceId);
    return device && this.describePc(device);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    const id = pcIdOf(deviceId);
    if (id === null) {
      observer.device(null);
      return { release: () => undefined };
    }
    const source = { pc: this.pcOf(id), startedUp: () => this.startedUp, find: () => this.devices.findDevice(id) };
    const observation = new CompanionObservation(source, observer, () => {
      if (this.observations.get(id) === observation) this.observations.delete(id);
    });
    this.observations.set(id, observation);
    return observation;
  }

  async execute({ deviceId, part, action, flow }: DeviceActionRequest): Promise<DeviceActionResult> {
    const refused = (reason: string) => ({ outcome: 'refused' as const, reason, data: { delivered: false } });
    const device = await this.find(deviceId);
    if (!device) return refused(GONE.device);
    if (part !== MAIN_DEVICE_PART) return refused(GONE.part);
    if (action !== 'lock' && action !== 'unlock') return refused(GONE.action);
    if (isIpad(device.platform)) return this.ipads.command(device.id, action === 'lock', flow?.sessionChangeId);
    // A PC that is not connected takes the stored state over when it connects.
    const delivered =
      action === 'lock'
        ? await this.gateway.sendLockCommand(device.id)
        : await this.gateway.sendUnlockCommand(device.id);
    if (delivered) return { outcome: 'sent', data: { delivered } };
    return { outcome: 'unreachable', reason: 'device_unreachable', data: { delivered } };
  }

  async rename(deviceId: string, name: string): Promise<void> {
    await this.management.update(this.requireId(deviceId), { name });
  }

  async remove(deviceId: string): Promise<void> {
    await this.management.remove(this.requireId(deviceId));
  }

  private requireId(deviceId: string): number {
    const id = pcIdOf(deviceId);
    if (id === null) throw new NotFoundException(GONE.device);
    return id;
  }

  private async find(deviceId: string) {
    const id = pcIdOf(deviceId);
    return id === null ? null : this.devices.findDevice(id);
  }

  private describePc(device: CompanionIdentity): DeviceDescription {
    const pc = this.pcs.get(device.id) ?? new CompanionPc();
    return companionDescription(device, pc.health(this.startedUp, device.platform));
  }

  private pcOf(id: number): CompanionPc {
    const known = this.pcs.get(id);
    if (known) return known;
    const pc = new CompanionPc();
    this.pcs.set(id, pc);
    return pc;
  }

  private hear(signal: CompanionSignal): void {
    // The connection of a deleted PC ends only after the PC is gone.
    if (signal.kind === 'disconnected' && !this.pcs.has(signal.deviceId)) return;
    const added = signal.kind === 'connected' && !this.pcs.has(signal.deviceId);
    const news = this.pcOf(signal.deviceId).take(signal);
    this.observations.get(signal.deviceId)?.hear(signal, news);
    if (signal.kind === 'removed') this.pcs.delete(signal.deviceId);
    if (added || signal.kind === 'renamed' || signal.kind === 'removed') this.registration?.changed();
  }

  private startupOver(): void {
    this.startedUp = true;
    for (const observation of this.observations.values()) observation.healthChanged();
  }
}
