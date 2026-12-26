// Companion PCs behind the real gateway service: sockets and the store are fakes.
import { DeviceProviderRegistry } from '../../devices/provider-registry.service';
import { CompanionDeviceManagementService } from '../companion-device-management.service';
import { CompanionGatewayService } from '../companion-gateway.service';
import { CompanionEventType, type CompanionSocket } from '../companion.types';
import { FakeCompanionDeviceStore } from '../fake-companion-device.store';
import { CompanionIpadLocks } from '../ipad-locks.service';
import { CompanionDeviceProvider } from './companion-device.provider';

export class CompanionRig {
  readonly store = new FakeCompanionDeviceStore();
  readonly gateway = new CompanionGatewayService(this.store);
  private sockets = 0;

  /** `registry`: where the provider registers itself. */
  static async create(registry = new DeviceProviderRegistry()) {
    const rig = new CompanionRig(registry);
    const { id } = await rig.store.registerDevice({ name: 'Laser PC', tokenHash: 'hash' });
    rig.provider.onModuleInit();
    return { rig, id, deviceId: String(id) };
  }

  readonly provider: CompanionDeviceProvider;
  readonly ipads = new CompanionIpadLocks(this.store, this.gateway);

  private constructor(readonly registry: DeviceProviderRegistry) {
    this.provider = new CompanionDeviceProvider(
      this.store,
      this.gateway,
      registry,
      new CompanionDeviceManagementService(this.store, this.gateway),
      this.ipads,
    );
  }

  async connect(id: number): Promise<{ socket: CompanionSocket; told: CompanionEventType[] }> {
    const told: CompanionEventType[] = [];
    const socket: CompanionSocket = {
      id: `socket-${(this.sockets += 1)}`,
      deviceId: null,
      sendEvent: (type: CompanionEventType) => told.push(type),
      close: () => this.gateway.socketClosed(socket),
    } as unknown as CompanionSocket;
    this.gateway.sockets.set(socket.id, socket);
    const device = await this.store.findDevice(id);
    if (device) this.gateway.deviceConnected(socket, device);
    return { socket, told };
  }

  disconnect(id: number): void {
    for (const socket of [...this.gateway.sockets.values()]) {
      if (socket.deviceId === id) this.gateway.socketClosed(socket);
    }
  }

  remove(id: number): Promise<void> {
    return this.provider.remove(String(id));
  }

  app(id: number, appName: string): void {
    this.gateway.handleForegroundAppEvent(id, { appName, pid: 1 });
  }
}
