import { Inject, Injectable, Logger } from '@nestjs/common';
import type { CompanionDeviceRecord, PinPhotoSettings } from '@attraccess/application-models';
import { COMPANION_DEVICE_STORE, type CompanionDeviceStore } from './companion-device.port';
import {
  CompanionEventType,
  CompanionForegroundAppDto,
  CompanionIdleDto,
  CompanionUsbDeviceDto,
  CompanionSocket,
} from './companion.types';
import { isIpad } from './ipad';

/** What happened to a PC, in the order it happened. */
export type CompanionSignal = { deviceId: number } & (
  | { kind: 'connected'; locked: boolean; platform?: string | null; canLock?: boolean | null }
  | { kind: 'disconnected' | 'removed' }
  | { kind: 'renamed'; name: string }
  /** The PC was told to lock or unlock. One that is not connected is told when it connects. */
  | { kind: 'told'; locked: boolean }
  /** An iPad said that it is locked or unlocked. */
  | { kind: 'reported'; locked: boolean }
  /** An iPad found out whether the app can lock it. */
  | { kind: 'described'; canLock: boolean }
  | { kind: 'idle' | 'active'; payload: CompanionIdleDto }
  | { kind: 'foreground_app_changed'; payload: CompanionForegroundAppDto }
  | { kind: 'usb_device_connected' | 'usb_device_disconnected'; payload: CompanionUsbDeviceDto }
);

type ConnectedDevice = Pick<CompanionDeviceRecord, 'id' | 'locked'> &
  Partial<Pick<CompanionDeviceRecord, 'platform' | 'canLock'>>;

/** `readyState` of a socket that no longer sends anything. */
const CLOSING = 2;

@Injectable()
export class CompanionGatewayService {
  private readonly logger = new Logger(CompanionGatewayService.name);

  // ponytail: simple map, one socket per device (last-wins on reconnect)
  readonly sockets = new Map<string, CompanionSocket>();
  private readonly listeners = new Set<(signal: CompanionSignal) => void>();

  public constructor(
    @Inject(COMPANION_DEVICE_STORE)
    private readonly devices: CompanionDeviceStore,
  ) {}

  public onSignal(listener: (signal: CompanionSignal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The socket belongs to this PC from now on. */
  public deviceConnected(socket: CompanionSocket, device: ConnectedDevice): void {
    const previous = socket.deviceId;
    socket.deviceId = device.id;
    socket.toldLocked = undefined;
    if (previous !== null && previous !== device.id) this.lostConnection(previous);
    // It may have closed while the PC was being looked up.
    if (!this.sockets.has(socket.id)) return;
    const { id: deviceId, locked, platform, canLock } = device;
    this.signal({ kind: 'connected', deviceId, locked, platform, canLock });
  }

  public socketClosed(socket: CompanionSocket): void {
    this.sockets.delete(socket.id);
    if (socket.deviceId !== null) this.lostConnection(socket.deviceId);
  }

  public isConnected(deviceId: number): boolean {
    return [...this.sockets.values()].some((socket) => socket.deviceId === deviceId);
  }

  /** Closes every connection of the PC. */
  public disconnectDevice(deviceId: number): void {
    for (const socket of [...this.sockets.values()].filter((candidate) => candidate.deviceId === deviceId)) {
      this.close(socket);
    }
  }

  /** An app that lost its network opens a new connection long before the old one is noticed to be dead. */
  public closeOlderConnections(current: CompanionSocket): void {
    for (const socket of this.sockets.values()) {
      if (socket !== current && socket.deviceId === current.deviceId) this.close(socket);
    }
  }

  private close(socket: CompanionSocket): void {
    try {
      (socket as unknown as { close(): void }).close();
    } catch {
      // ignore
    }
  }

  public deviceRemoved(deviceId: number): void {
    this.signal({ kind: 'removed', deviceId });
  }

  public async getResourcesForDevice(deviceId: number): Promise<Array<{ id: number; name: string }>> {
    return this.devices.findResourcesControlledBy(deviceId);
  }

  public async sendLockCommand(deviceId: number): Promise<boolean> {
    // persist first so a restarted/offline device re-locks on next authenticate
    await this.devices.setLocked(deviceId, true);
    return this.tellLocked(deviceId, true);
  }

  public async sendUnlockCommand(deviceId: number): Promise<boolean> {
    await this.devices.setLocked(deviceId, false);
    return this.tellLocked(deviceId, false);
  }

  /** The PC is told another stored state than the one it connected with. */
  public lockTakenOver(deviceId: number, locked: boolean): void {
    if (this.isConnected(deviceId)) this.signal({ kind: 'told', deviceId, locked });
  }

  /** The iPads with a signed-in connection. */
  public connectedIpads(): number[] {
    const sockets = [...this.sockets.values()].filter(({ platform }) => isIpad(platform));
    return [...new Set(sockets.flatMap(({ deviceId }) => (deviceId === null ? [] : [deviceId])))];
  }

  /** What the connection of the device was told last; undefined while it has none or did not sign in yet. */
  public toldLocked(deviceId: number): boolean | undefined {
    return this.newestSocket(deviceId)?.toldLocked;
  }

  /** Tells an iPad to lock or unlock and to answer with `commandId`; false when its app is not open. */
  public sendIpadLock(deviceId: number, locked: boolean, commandId: string): boolean {
    const type = locked ? CompanionEventType.COMPANION_LOCK_PC : CompanionEventType.COMPANION_UNLOCK_PC;
    const socket = this.sendCommandToDevice(deviceId, type, { commandId });
    if (socket) socket.toldLocked = locked;
    return socket !== null;
  }

  /** The iPad refused what it was told and stays as it was. */
  public ipadTold(deviceId: number, locked: boolean): void {
    const socket = this.newestSocket(deviceId);
    if (socket) socket.toldLocked = locked;
  }

  public ipadReported(deviceId: number, locked: boolean): void {
    if (this.isConnected(deviceId)) this.signal({ kind: 'reported', deviceId, locked });
  }

  public ipadDescribed(deviceId: number, canLock: boolean): void {
    this.signal({ kind: 'described', deviceId, canLock });
  }

  /** A PC that connected again before its old connection ended is still there. */
  private lostConnection(deviceId: number): void {
    if (!this.isConnected(deviceId)) this.signal({ kind: 'disconnected', deviceId });
  }

  private tellLocked(deviceId: number, locked: boolean): boolean {
    const type = locked ? CompanionEventType.COMPANION_LOCK_PC : CompanionEventType.COMPANION_UNLOCK_PC;
    const socket = this.sendCommandToDevice(deviceId, type);
    if (!socket) return false;
    socket.toldLocked = locked;
    this.signal({ kind: 'told', deviceId, locked });
    return true;
  }

  public sendDeviceRenamed(deviceId: number, deviceName: string): void {
    this.sendCommandToDevice(deviceId, CompanionEventType.COMPANION_DEVICE_RENAMED, { deviceName });
    this.signal({ kind: 'renamed', deviceId, name: deviceName });
  }

  public sendAutoLogoffChanged(deviceId: number, autoLogoffSeconds: number): void {
    this.sendCommandToDevice(deviceId, CompanionEventType.COMPANION_AUTO_LOGOFF_CHANGED, { autoLogoffSeconds });
  }

  public sendPinPhotoSettings(deviceId: number, settings: PinPhotoSettings): void {
    this.sendCommandToDevice(deviceId, CompanionEventType.COMPANION_PIN_PHOTOS_CHANGED, settings);
  }

  public handleIdleEvent(deviceId: number, payload: CompanionIdleDto): void {
    this.signal({ kind: 'idle', deviceId, payload });
  }

  public handleActiveEvent(deviceId: number, payload: CompanionIdleDto): void {
    this.signal({ kind: 'active', deviceId, payload });
  }

  public handleForegroundAppEvent(deviceId: number, payload: CompanionForegroundAppDto): void {
    this.signal({ kind: 'foreground_app_changed', deviceId, payload });
  }

  public handleUsbConnectedEvent(deviceId: number, payload: CompanionUsbDeviceDto): void {
    this.signal({ kind: 'usb_device_connected', deviceId, payload });
  }

  public handleUsbDisconnectedEvent(deviceId: number, payload: CompanionUsbDeviceDto): void {
    this.signal({ kind: 'usb_device_disconnected', deviceId, payload });
  }

  private sendCommandToDevice(
    deviceId: number,
    type: CompanionEventType,
    payload: unknown = {},
  ): CompanionSocket | null {
    const socket = this.newestSocket(deviceId);
    if (!socket) {
      this.logger.warn(`Device ${deviceId} not connected, cannot send ${type}`);
      return null;
    }
    try {
      socket.sendEvent(type, payload);
      return socket;
    } catch (error) {
      this.logger.error(`Failed to send ${type} to device ${deviceId}: ${(error as Error).message}`);
      return null;
    }
  }

  /** The newest connection: an older one may be dead without anybody having noticed yet. */
  private newestSocket(deviceId: number): CompanionSocket | undefined {
    return [...this.sockets.values()].filter((s) => s.deviceId === deviceId && !(s.readyState >= CLOSING)).at(-1);
  }

  private signal(signal: CompanionSignal): void {
    for (const listener of [...this.listeners]) listener(signal);
  }
}
