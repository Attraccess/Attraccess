// What Attraccess relies on in every device provider. A provider runs these cases with one of its devices; what its
// devices do is tested where the provider lives.
import type {
  DeviceAction,
  DeviceActionRequest,
  DeviceDescription,
  DeviceObserver,
  DeviceProvider,
  DeviceState,
  DeviceStateEffect,
  DeviceStateReading,
} from './plugin-devices';

export interface DeviceProviderContractHarness {
  provider: DeviceProvider;
  /** A device that exists and can be reached. */
  deviceId: string;
  /** An ID this provider could have given to a device it does not have. */
  unknownDeviceId: string;
  /** Makes the device report something, if the provider can be made to. */
  report?(): Promise<void> | void;
  /** The source of the devices can no longer be heard, and can be again. */
  disconnect(): Promise<void> | void;
  reconnect(): Promise<void> | void;
  stop?(): Promise<void> | void;
}

type Said =
  | { kind: 'snapshot'; device: DeviceDescription; readings: readonly DeviceStateReading[] }
  | { kind: 'readings'; readings: readonly DeviceStateReading[] }
  | { kind: 'device'; device: DeviceDescription | null }
  | { kind: 'settled' | 'health' | 'event' | 'interrupted' };

function listener() {
  const said: Said[] = [];
  const observer: DeviceObserver = {
    snapshot: (device, readings) => said.push({ kind: 'snapshot', device, readings }),
    settled: () => said.push({ kind: 'settled' }),
    readings: (readings) => said.push({ kind: 'readings', readings }),
    health: () => said.push({ kind: 'health' }),
    event: () => said.push({ kind: 'event' }),
    device: (device) => said.push({ kind: 'device', device }),
    interrupted: () => said.push({ kind: 'interrupted' }),
  };
  return { said, observer, count: (kind: Said['kind']) => said.filter((entry) => entry.kind === kind).length };
}

async function eventually(check: () => void): Promise<void> {
  const deadline = Date.now() + 4_000;
  for (;;) {
    try {
      return check();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

function expectEffect(states: readonly DeviceState[], action: DeviceAction, effect: DeviceStateEffect): void {
  expect(effect.state).toBeTruthy();
  if (effect.argument !== undefined) {
    // An argument that may be left empty would set nothing.
    const required = action.arguments?.find(({ key }) => key === effect.argument)?.required;
    expect({ action: action.key, argument: effect.argument, required }).toMatchObject({ required: true });
    return;
  }
  const type = states.find(({ key }) => key === effect.state)?.type;
  if (!type || effect.value === null) return;
  expect(typeof effect.value).toBe(type === 'boolean' || type === 'number' ? type : 'string');
}

export function runDeviceProviderContract(
  name: string,
  createHarness: () => Promise<DeviceProviderContractHarness>,
): void {
  describe(`${name} as a device provider`, () => {
    let harness: DeviceProviderContractHarness;

    beforeEach(async () => {
      harness = await createHarness();
    });

    afterEach(async () => {
      await harness.stop?.();
    });

    const describeDevice = async () => (await harness.provider.describe(harness.deviceId)) as DeviceDescription;

    it('hands over a PNG, JPEG or WebP for the pictures it names, or null', async () => {
      const { picture } = await describeDevice();
      for (const kind of ['product', 'logo'] as const) {
        const key = picture?.[kind];
        if (!key || !harness.provider.picture) continue;
        const bytes = await harness.provider.picture({ kind, key, signal: new AbortController().signal });
        if (bytes === null) continue;
        const start = [...bytes.slice(0, 12)].map((byte) => String.fromCharCode(byte)).join('');
        expect(/^(\x89PNG|\xff\xd8\xff|RIFF[\s\S]{4}WEBP)/.test(start)).toBe(true);
      }
    });

    it('describes the same device in the list and alone, with unique keys and both languages', async () => {
      const device = await describeDevice();
      const listed = (await harness.provider.list()).find(({ id }) => id === harness.deviceId);
      expect(listed).toMatchObject({ id: device.id, name: device.name });
      expect(device.parts.length).toBeGreaterThan(0);
      const unique = (keys: string[]) => expect(new Set(keys).size).toBe(keys.length);
      unique(device.parts.map(({ key }) => key));
      for (const part of device.parts) {
        unique(part.states.map(({ key }) => key));
        unique(part.events.map(({ key }) => key));
        unique(part.actions.map(({ key }) => key));
        for (const { name } of [part, ...part.states, ...part.events, ...part.actions]) {
          expect(name.en).toBeTruthy();
          expect(name.de).toBeTruthy();
        }
      }
    });

    it('names only arguments it has, and values that fit, as what an action sets for good', async () => {
      for (const { states, actions } of (await describeDevice()).parts) {
        for (const action of actions) for (const effect of action.sets ?? []) expectEffect(states, action, effect);
      }
    });

    it('says that a device does not exist', async () => {
      await expect(harness.provider.describe(harness.unknownDeviceId)).resolves.toBeNull();
      const { said, observer } = listener();
      const observation = harness.provider.observe(harness.unknownDeviceId, observer);
      await eventually(() => expect(said).toContainEqual({ kind: 'device', device: null }));
      observation.release();
    });

    it('starts with the device as a whole, with values of the states it described', async () => {
      const { said, observer } = listener();
      const observation = harness.provider.observe(harness.deviceId, observer);
      observation.focus?.('all');
      await eventually(() => expect(said.some(({ kind }) => kind === 'snapshot')).toBe(true));
      const first = said.findIndex(({ kind }) => kind === 'snapshot');
      expect(said.slice(0, first).filter(({ kind }) => ['readings', 'event', 'health'].includes(kind))).toEqual([]);
      const { device } = said[first] as Extract<Said, { kind: 'snapshot' }>;
      expect(device.id).toBe(harness.deviceId);
      for (const entry of said) {
        if (entry.kind !== 'snapshot' && entry.kind !== 'readings') continue;
        for (const { part, state, reading } of entry.readings) {
          const known = device.parts.find(({ key }) => key === part)?.states.some(({ key }) => key === state);
          expect({ part, state, known }).toEqual({ part, state, known: true });
          expect(reading.available).toBe(reading.value !== null && reading.reason === null);
        }
      }
      observation.release();
    });

    it.each([
      ['all of it', 'all'],
      ['its health only', []],
    ] as const)(
      'says to whoever looks at %s when it no longer hears the device, and starts over',
      async (_, states) => {
        const { count, observer } = listener();
        const observation = harness.provider.observe(harness.deviceId, observer);
        observation.focus?.(states, { health: true });
        await eventually(() => expect(count('snapshot')).toBeGreaterThan(0));
        const before = { interrupted: count('interrupted'), snapshot: count('snapshot') };
        await harness.disconnect();
        await eventually(() => expect(count('interrupted')).toBeGreaterThan(before.interrupted));
        await harness.reconnect();
        await eventually(() => expect(count('snapshot')).toBeGreaterThan(before.snapshot));
        observation.release();
      },
    );

    it('says nothing more after the observation was released', async () => {
      const { said, observer, count } = listener();
      const observation = harness.provider.observe(harness.deviceId, observer);
      observation.focus?.('all');
      await eventually(() => expect(count('snapshot')).toBeGreaterThan(0));
      observation.release();
      const before = said.length;
      await harness.report?.();
      await harness.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(said).toHaveLength(before);
    });

    it('sends nothing to a device, part or action it does not have', async () => {
      const part = (await describeDevice()).parts[0];
      const request: DeviceActionRequest = {
        deviceId: harness.deviceId,
        part: part.key,
        action: 'no-such-action',
        arguments: {},
        origin: 'test',
        executionId: '00000000-0000-4000-8000-000000000001',
        correlationId: null,
        flow: null,
      };
      for (const wrong of [
        request,
        { ...request, part: 'no-such-part' },
        { ...request, deviceId: harness.unknownDeviceId },
      ]) {
        const { outcome, reason } = await harness.provider.execute(wrong);
        expect(outcome).toBe('refused');
        expect(reason).toBeTruthy();
      }
    });
  });
}
