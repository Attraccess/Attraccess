// A provider in memory that does what a test tells it.
import {
  deviceReading,
  MAIN_DEVICE_PART,
  unavailableReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceEventOccurrence,
  type DeviceHealthState,
  type DeviceObservation,
  type DeviceObserver,
  type DeviceProvider,
  type DeviceReading,
  type DeviceReadRequest,
  type DeviceStateRef,
  type DeviceValue,
} from '@attraccess/plugins-backend-sdk';

const same = (text: string) => ({ en: text, de: text });

/** A plug with a switch, power and a counter, and a second part with buttons. */
export const plugDescription = (id = 'plug'): DeviceDescription => ({
  id,
  name: 'Laser plug',
  type: 'plug',
  health: { state: 'reachable', reason: null, since: null },
  parts: [
    {
      key: MAIN_DEVICE_PART,
      name: same('Socket'),
      states: [
        { key: 'on', name: same('On'), type: 'boolean', readable: true },
        { key: 'power', name: same('Power'), type: 'number', unit: 'W', readable: true },
        { key: 'energy', name: same('Energy'), type: 'number', unit: 'kWh', cumulative: true },
        { key: 'alarm', name: same('Last alarm'), type: 'text' },
        {
          key: 'mode',
          name: same('Mode'),
          type: 'enum',
          options: [
            { value: 'eco', name: same('Eco') },
            { value: 'full', name: same('Full') },
          ],
        },
      ],
      events: [],
      actions: [
        { key: 'on', name: same('Switch on'), timeoutSeconds: 1, confirms: true },
        { key: 'toggle', name: same('Toggle'), timeoutSeconds: 1, confirms: true },
        { key: 'publish', name: same('Publish'), timeoutSeconds: 1, confirms: false },
        {
          key: 'dim',
          name: same('Dim'),
          timeoutSeconds: 1,
          confirms: true,
          arguments: [
            {
              key: 'level',
              name: same('Level'),
              type: 'number',
              min: 0,
              max: 100,
              step: 1,
              required: true,
              control: 'slider',
            },
            { key: 'note', name: same('Note'), type: 'text' },
          ],
        },
      ],
    },
    {
      key: 'input:0',
      name: same('Input'),
      states: [],
      events: [
        {
          key: 'pressed',
          name: same('Pressed'),
          filters: [
            {
              key: 'kind',
              name: same('Kind'),
              type: 'choice',
              options: [
                { value: 'short', name: same('Short') },
                { value: 'long', name: same('Long') },
              ],
            },
          ],
          recoversMissed: true,
        },
      ],
      actions: [{ key: 'on', name: same('Switch on'), timeoutSeconds: 1, confirms: true }],
    },
  ],
});

const keyOf = ({ part, state }: DeviceStateRef) => `${part}/${state}`;

export class FakeDeviceProvider implements DeviceProvider {
  readonly name = 'Fake';
  readonly devices = new Map<string, DeviceDescription>();
  readonly observers = new Map<string, DeviceObserver>();
  readonly focus = new Map<string, readonly DeviceStateRef[] | 'all'>();
  /** The devices whose health somebody looks at. */
  readonly healthFocus = new Set<string>();
  readonly values = new Map<string, DeviceReading>();
  readonly executed: DeviceActionRequest[] = [];
  connected = true;
  answer: (request: DeviceActionRequest) => Promise<DeviceActionResult> = async () => ({ outcome: 'confirmed' });
  readAnswer: ((request: DeviceReadRequest) => Promise<DeviceReading>) | null = null;

  constructor(...devices: DeviceDescription[]) {
    for (const device of devices.length > 0 ? devices : [plugDescription()]) this.devices.set(device.id, device);
  }

  async list() {
    this.assertConnected();
    return [...this.devices.values()];
  }

  async describe(deviceId: string) {
    this.assertConnected();
    return this.devices.get(deviceId) ?? null;
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    if (this.observers.has(deviceId)) throw new Error('Observed twice.');
    this.observers.set(deviceId, observer);
    if (this.connected) this.snapshot(deviceId);
    else observer.interrupted('disconnected');
    return {
      release: () => {
        if (this.observers.get(deviceId) === observer) this.observers.delete(deviceId);
      },
      focus: (states, { health = false } = {}) => {
        this.focus.set(deviceId, states);
        if (health) this.healthFocus.add(deviceId);
        else this.healthFocus.delete(deviceId);
      },
    };
  }

  async read(request: DeviceReadRequest): Promise<DeviceReading> {
    if (this.readAnswer) return this.readAnswer(request);
    const held = this.values.get(keyOf(request)) ?? null;
    return this.connected && held ? held : unavailableReading('device_unreachable', held);
  }

  async execute(request: DeviceActionRequest): Promise<DeviceActionResult> {
    this.executed.push(request);
    return this.answer(request);
  }

  private assertConnected() {
    if (!this.connected) throw new Error('The fake is not connected.');
  }

  // --- what a test does ----------------------------------------------------------------------------

  snapshot(deviceId = 'plug', settling = false): void {
    const observer = this.observers.get(deviceId);
    const device = this.devices.get(deviceId);
    if (!device) return observer?.device(null);
    const readings = [...this.values].map(([key, reading]) => {
      const [part, state] = key.split('/');
      return { part, state, reading };
    });
    observer?.snapshot(device, readings, { settling });
  }

  set(state: string, value: DeviceValue, { live = true, part = MAIN_DEVICE_PART, deviceId = 'plug' } = {}): void {
    const reading = deviceReading(value, { observedAt: new Date().toISOString() });
    this.setReading(state, reading, { live, part, deviceId });
  }

  setReading(
    state: string,
    reading: DeviceReading,
    { live = true, part = MAIN_DEVICE_PART, deviceId = 'plug' } = {},
  ): void {
    this.values.set(keyOf({ part, state }), reading);
    if (this.connected) this.observers.get(deviceId)?.readings([{ part, state, reading }], { live });
  }

  health(state: DeviceHealthState, reason: string | null = null, deviceId = 'plug'): void {
    const device = this.devices.get(deviceId) as DeviceDescription;
    const health = { state, reason, since: null };
    this.devices.set(deviceId, { ...device, health });
    this.observers.get(deviceId)?.health(health);
  }

  event(occurrence: Partial<DeviceEventOccurrence> = {}, deviceId = 'plug'): void {
    this.observers.get(deviceId)?.event({
      part: 'input:0',
      event: 'pressed',
      data: { kind: 'short' },
      observedAt: new Date().toISOString(),
      ...occurrence,
    });
  }

  disconnect(): void {
    this.connected = false;
    for (const observer of this.observers.values()) observer.interrupted('disconnected');
  }

  reconnect(): void {
    this.connected = true;
    for (const deviceId of this.observers.keys()) this.snapshot(deviceId);
  }

  /** The device is gone, as if someone took it away; not `DeviceProvider.remove`, which this fake does not offer. */
  forget(deviceId = 'plug'): void {
    this.devices.delete(deviceId);
    this.observers.get(deviceId)?.device(null);
  }
}
