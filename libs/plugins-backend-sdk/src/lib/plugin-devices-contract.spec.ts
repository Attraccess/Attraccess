import type {
  DeviceActionRequest,
  DeviceDescription,
  DeviceObservation,
  DeviceObserver,
  DeviceProvider,
} from './plugin-devices';
import { deviceReading } from './plugin-devices';
import { runDeviceProviderContract } from './plugin-devices-contract.test-cases';

const LAMP: DeviceDescription = {
  id: 'lamp',
  name: 'Lamp',
  parts: [
    {
      key: 'main',
      name: { en: 'Lamp', de: 'Lampe' },
      states: [{ key: 'on', name: { en: 'On', de: 'An' }, type: 'boolean' }],
      events: [{ key: 'pressed', name: { en: 'Pressed', de: 'Gedrückt' } }],
      actions: [
        { key: 'toggle', name: { en: 'Toggle', de: 'Umschalten' }, timeoutSeconds: 5, confirms: true },
        {
          key: 'off',
          name: { en: 'Switch off', de: 'Ausschalten' },
          timeoutSeconds: 5,
          confirms: true,
          sets: [
            { state: 'on', value: false },
            { state: 'scene', value: null },
          ],
        },
        {
          key: 'switch',
          name: { en: 'Switch', de: 'Schalten' },
          timeoutSeconds: 5,
          confirms: true,
          arguments: [{ key: 'on', name: { en: 'On', de: 'An' }, type: 'boolean', required: true }],
          sets: [{ state: 'on', argument: 'on' }],
        },
      ],
    },
  ],
  health: { state: 'reachable', reason: null, since: null },
};

/** The smallest provider that keeps the contract: one lamp in memory. */
class LampProvider implements DeviceProvider {
  readonly name = 'Lamps';
  private on = false;
  private readonly observers = new Set<DeviceObserver>();

  async list() {
    return [LAMP];
  }

  async describe(deviceId: string) {
    return deviceId === LAMP.id ? LAMP : null;
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    if (deviceId !== LAMP.id) {
      observer.device(null);
      return { release: () => undefined };
    }
    this.observers.add(observer);
    observer.snapshot(LAMP, this.readings());
    return { release: () => this.observers.delete(observer) };
  }

  async execute({ deviceId, part, action, arguments: given }: DeviceActionRequest) {
    const next = { toggle: !this.on, off: false, switch: given.on === true }[action];
    if (deviceId !== LAMP.id || part !== 'main' || next === undefined) {
      return { outcome: 'refused' as const, reason: 'unknown_action' };
    }
    this.set(next);
    return { outcome: 'confirmed' as const };
  }

  toggle(): void {
    this.set(!this.on);
  }

  private set(on: boolean): void {
    this.on = on;
    for (const observer of this.observers) observer.readings(this.readings(), { live: true });
  }

  disconnect(): void {
    for (const observer of this.observers) observer.interrupted('offline');
  }

  reconnect(): void {
    for (const observer of this.observers) observer.snapshot(LAMP, this.readings());
  }

  private readings() {
    return [{ part: 'main', state: 'on', reading: deviceReading(this.on) }];
  }
}

runDeviceProviderContract('The example lamp', async () => {
  const provider = new LampProvider();
  return {
    provider,
    deviceId: LAMP.id,
    unknownDeviceId: 'another-lamp',
    report: () => provider.toggle(),
    disconnect: () => provider.disconnect(),
    reconnect: () => provider.reconnect(),
  };
});
