// The settings and the reading of the two state nodes over the plugin's own registry, credentials and HTTP client.
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { ShellyDeviceApiService } from '../communication/device-api.service';
import { ShellyHttpClient } from '../communication/http-client';
import { DeviceCredentialsService } from '../devices/credentials/service';
import type { DeviceRegistryService } from '../devices/registry/service';
import type { ShellyDevice } from '../devices/registry/storage';
import { createShellyStateNodes } from './state-nodes';
import { ShellyStateReadService } from './state-read.service';
import { ShellyStateSchemaService, OFFER_CACHE_MS } from './state-schema.service';

const device = (overrides: Partial<ShellyDevice> = {}) =>
  ({
    id: 7,
    name: 'Saw',
    ipAddress: '192.0.2.7',
    generation: 2,
    model: 'SNSW-001P16EU',
    authState: 'none',
    adminPasswordState: 'missing',
    ...overrides,
  }) as ShellyDevice;

let devices: ShellyDevice[];
let status: unknown;
let now: number;
const registry = {
  list: jest.fn(async () => devices),
  findById: jest.fn(async (id: number) => devices.find((candidate) => candidate.id === id) ?? null),
  findAdminPassword: jest.fn(async (): Promise<{ encrypted: string; username: string } | null> => null),
  markAdminPasswordRejected: jest.fn(),
  updateAuthState: jest.fn(),
};
const fetchMock = jest.fn();
const nodesChanging = jest.fn();
const warn = jest.fn();
let changed: ReturnType<typeof createShellyStateNodes>[0];
let read: ReturnType<typeof createShellyStateNodes>[1];

const answer = (body: unknown, code = 200, headers = {}) =>
  ({ ok: code < 400, status: code, headers: new Headers(headers), json: async () => body }) as unknown as Response;
const offline = () => fetchMock.mockRejectedValue(new TypeError('fetch failed', { cause: { code: 'EHOSTUNREACH' } }));

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = fetchMock as typeof fetch;
  devices = [device()];
  status = {
    'switch:0': { output: true, apower: 60, aenergy: { total: 1500 } },
    'switch:1': { output: false },
    'pm1:0': { apower: 5 },
  };
  now = 0;
  saving = new Map();
  fetchMock.mockReset().mockImplementation(async () => answer(status));
  const api = new ShellyDeviceApiService(new ShellyHttpClient());
  const typed = registry as unknown as DeviceRegistryService;
  const secrets = { decrypt: (cipher: string) => cipher.slice(4, -1) };
  const credentials = new DeviceCredentialsService({ secrets } as unknown as PluginContext, typed, api);
  const schemas = new ShellyStateSchemaService(typed, credentials, api);
  schemas.clock = () => now;
  const reads = new ShellyStateReadService(typed, credentials, api);
  [changed, read] = createShellyStateNodes(() => ({ schemas, reads, triggers: { nodesChanging } }), { warn });
});

const SWITCH = { kind: 'switch', id: 0 };
const POWER = { deviceId: 7, component: SWITCH, value: 'power' };

type Choice = { const: unknown; title: string; translations?: { de: { title: string } } };
type Property = {
  title: string;
  description?: string;
  default?: unknown;
  unit?: string;
  oneOf: Choice[];
  properties: Record<'kind' | 'id', Property>;
};
type Schema = {
  required: string[];
  properties: Record<string, Property>;
  preview: { label: string; value: string; translations: { de: { label: string; value: string } } }[];
};

const schemaOf = async (definition: typeof changed | typeof read, config: object, purpose?: 'editor' | 'preview') =>
  (await definition.resolveConfigSchema?.({ ...config }, { purpose } as never)) as unknown as Schema;
const titles = (property: Property) => property.oneOf.map(({ title }) => title);
/** What the host shares between the nodes of one save. */
let saving: Map<string, unknown>;
const errorsOf = async (definition: typeof changed | typeof read, config: object) =>
  ((await definition.validateConfig?.({ ...config }, saving)) ?? []).map(({ field }) => field);

describe('the settings of the Shelly state nodes', () => {
  it('narrows from the device to a part and to its values', async () => {
    const none = await schemaOf(changed, {});
    expect(Object.keys(none.properties)).toEqual(['deviceId']);
    expect(none.required).toEqual(['deviceId', 'component', 'value']);
    expect(titles(none.properties.deviceId)).toEqual(['Saw (SNSW-001P16EU)']);
    expect(fetchMock).not.toHaveBeenCalled();

    const part = (await schemaOf(changed, { deviceId: 7 })).properties;
    expect(Object.keys(part)).toEqual(['deviceId', 'component']);
    expect(titles(part.component.properties.kind)).toEqual(['Switch output', 'Power meter']);

    const value = (await schemaOf(changed, { deviceId: 7, component: SWITCH })).properties;
    expect(titles(value.component.properties.id)).toEqual(['Switch 0', 'Switch 1']);
    expect(titles(value.value)).toEqual(['Output', 'Power (W)', 'Energy counter (kWh)']);
    expect(value.value.oneOf[2].translations?.de.title).toBe('Energiezähler (kWh)');
  });

  it('preselects the only part, and shows its values at once', async () => {
    status = { 'switch:0': { output: true } };
    const { component, value } = (await schemaOf(read, { deviceId: 7 })).properties;
    expect([component.properties.kind.default, component.properties.id.default]).toEqual(['switch', 0]);
    expect(titles(value)).toEqual(['Output']);
  });

  it('asks for what each condition needs, in the order of the Matter node', async () => {
    const keys = async (config: object) => Object.keys((await schemaOf(changed, config)).properties).slice(3);
    expect(await keys(POWER)).toEqual(['startWhen', 'minimumChange', 'checkCurrent']);
    expect(await keys({ ...POWER, startWhen: 'above' })).toEqual(['startWhen', 'limit', 'hysteresis', 'checkCurrent']);
    expect(await keys({ ...POWER, value: 'output' })).toEqual(['startWhen', 'checkCurrent']);
    expect(await keys({ ...POWER, value: 'output', startWhen: 'becomes' })).toEqual([
      'startWhen',
      'equals',
      'checkCurrent',
    ]);
    expect(await keys({ ...POWER, startWhen: 'nonsense' })).toEqual(['startWhen', 'checkCurrent']);
    const { properties, required } = await schemaOf(changed, { ...POWER, startWhen: 'below' });
    expect(properties.limit.unit).toBe('W');
    expect(required).toContain('limit');
    expect(Object.keys((await schemaOf(read, POWER)).properties).slice(3)).toEqual(['failureBehavior']);
  });

  it('has no notice in any of its fields', async () => {
    const schemas = [await schemaOf(changed, { ...POWER, startWhen: 'above' }), await schemaOf(read, POWER)];
    expect(JSON.stringify(schemas)).not.toContain('notice');
  });

  it('keeps the saved choice of a device that is offline', async () => {
    offline();
    const { component, value } = (await schemaOf(read, POWER)).properties;
    expect(component.description).toContain('cannot be read now');
    expect(component.description).toContain('Try again');
    expect(titles(component.properties.kind)).toEqual(['Switch output']);
    expect(titles(component.properties.id)).toEqual(['Switch 0']);
    expect(titles(value)).toEqual(['Power (W)']);
    expect(await errorsOf(read, POWER)).toEqual([]);
  });

  it('offers no value the part does not have, names the saved one and refuses it', async () => {
    status = { 'switch:0': { output: true } };
    const { properties } = await schemaOf(changed, { ...POWER, startWhen: 'above', limit: 100 });
    expect(titles(properties.value)).toEqual(['Output']);
    expect(properties.value.description).toBe('This part does not offer Power (W).');
    expect(properties).not.toHaveProperty('limit');
    expect(await errorsOf(read, POWER)).toEqual(['value']);
  });

  it.each([
    [{ kind: 'cover', id: 2 }, [], 'Cover 2 is not on this device.'],
    [{ kind: 'switch', id: 2 }, ['Switch 0'], 'Switch 2 is not on this device.'],
  ])('offers no part the device does not have, names the saved one and refuses it: %j', async (saved, ids, note) => {
    status = { 'switch:0': { output: true } };
    const config = { ...POWER, component: saved };
    const { properties } = await schemaOf(read, config);
    expect(titles(properties.component.properties.kind)).toEqual(['Switch output']);
    expect(titles(properties.component.properties.id)).toEqual(ids);
    expect(properties.component.description).toBe(note);
    expect(properties).not.toHaveProperty('value');
    expect(await errorsOf(read, config)).toEqual(['component']);
  });

  it.each<[string, Partial<ShellyDevice>, string]>([
    ['without a password', { authState: 'required' }, 'admin password'],
    ['whose password was rejected', { authState: 'required', adminPasswordState: 'rejected' }, 'admin password'],
    ['of an unknown generation', { generation: null }, 're-probe'],
  ])('says what to do about a device %s', async (_name, state, note) => {
    devices = [device(state)];
    expect((await schemaOf(read, { deviceId: 7 })).properties.component.description).toContain(note);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says that a device has nothing to read, also when another one was set up before', async () => {
    status = { sys: {} };
    for (const config of [{ deviceId: 7 }, POWER]) {
      const { component } = (await schemaOf(read, config)).properties;
      expect(component.description).toBe('This device has no part with such values.');
    }
  });

  it('offers no deleted device, names it, keeps the rest of the choice and refuses it', async () => {
    devices = [device({ id: 8, name: 'Lathe' })];
    const gone = (await schemaOf(read, POWER)).properties;
    expect(titles(gone.deviceId)).toEqual(['Lathe (SNSW-001P16EU)']);
    expect(gone.deviceId.description).toContain('Device #7 was deleted');
    expect(gone.component.description).toContain('deleted');
    expect(titles(gone.value)).toEqual(['Power (W)']);
    expect(await errorsOf(read, POWER)).toEqual(['deviceId']);
  });

  it.each([
    [{}, ['deviceId', 'component', 'value']],
    [{ ...POWER, component: { kind: 'nonsense', id: 0 } }, ['component']],
    [{ ...POWER, value: 'voltage' }, ['value']],
    [{ ...POWER, startWhen: 'above' }, ['limit']],
    [{ ...POWER, startWhen: 'above', limit: '100', hysteresis: -1 }, ['limit', 'hysteresis']],
    [{ ...POWER, startWhen: 'above', limit: 100 }, []],
    [{ ...POWER, startWhen: 'becomes' }, ['startWhen']],
    [{ ...POWER, minimumChange: -1 }, ['minimumChange']],
    [{ ...POWER, value: 'output', startWhen: 'becomes' }, ['equals']],
    [{ ...POWER, value: 'output', startWhen: 'becomes', equals: 'false' }, []],
  ])('checks the trigger %j', async (config, fields) => {
    expect(await errorsOf(changed, config)).toEqual(fields);
    expect(nodesChanging).toHaveBeenCalled();
  });

  it('checks the failure behaviour of the read node', async () => {
    expect(await errorsOf(read, { ...POWER, failureBehavior: 'explode' })).toEqual(['failureBehavior']);
    expect(read.getFailureBehavior?.({ failureBehavior: 'failure-output' })).toBe('failure-output');
    expect(read.getFailureKind?.(new Error('x'))).toBe('node-failure');
  });

  it('asks a device once for all nodes that are saved together', async () => {
    await Promise.all([errorsOf(read, POWER), errorsOf(changed, POWER), schemaOf(read, POWER)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now += OFFER_CACHE_MS;
    saving = new Map();
    await errorsOf(read, POWER);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks each device once per save, however long the others take to fail', async () => {
    devices = [device(), device({ id: 8, ipAddress: '192.0.2.8' })];
    fetchMock.mockImplementation(async () => {
      now += OFFER_CACHE_MS;
      throw new TypeError('fetch failed');
    });
    for (const deviceId of [7, 8, 7, 8]) await errorsOf(read, { ...POWER, deviceId });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('counts how long an answer holds from when it came', async () => {
    fetchMock.mockImplementation(async () => {
      now += OFFER_CACHE_MS;
      return answer(status);
    });
    await schemaOf(read, POWER);
    now += OFFER_CACHE_MS - 1;
    await schemaOf(read, POWER);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now += 1;
    await schemaOf(read, POWER);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never asks about a device nobody knows how to talk to', async () => {
    devices = [device({ generation: null })];
    expect(await errorsOf(read, POWER)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('writes the settings on the canvas without contacting the device', async () => {
    const rows = async (definition: typeof changed | typeof read, config: object) =>
      (await schemaOf(definition, config, 'preview')).preview.map(({ value, translations }) => [
        value,
        translations.de.value,
      ]);
    expect(await rows(read, POWER)).toEqual([
      ['Saw', 'Saw'],
      ['Switch 0', 'Schalter 0'],
      ['Power', 'Leistung'],
    ]);
    const start = async (config: object) => (await rows(changed, { ...POWER, ...config }))[3];
    expect(await start({})).toEqual(['Any change', 'Jede Änderung']);
    expect(await start({ minimumChange: 1.5 })).toEqual(['Any change of at least 1.5 W', 'Jede Änderung ab 1,5 W']);
    expect(await start({ startWhen: 'above', limit: 1000 })).toEqual(['Rises above 1,000 W', 'Steigt über 1.000 W']);
    expect(await start({ startWhen: 'below' })).toEqual(['Falls below ?', 'Fällt unter ?']);
    expect(await start({ value: 'output', startWhen: 'becomes', equals: 'true' })).toEqual([
      'Becomes On',
      'Wechselt zu Ein',
    ]);
    expect(await start({ value: 'output', startWhen: 'becomes' })).toEqual(['Becomes ?', 'Wechselt zu ?']);
    expect((await rows(changed, {})).map(([value]) => value)).toEqual(Array(4).fill('Not selected'));
    expect((await rows(read, { deviceId: 9 }))[0][0]).toBe('#9');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Shelly read state', () => {
  const run = (config: object, input = {}) =>
    read.execute({ id: 'n', type: read.type, data: { ...config } }, input as never, {} as never) as Promise<{
      payload: { shelly: Record<string, unknown> };
      outputHandle: string;
    }>;

  it('asks the device each time and passes the input on', async () => {
    const energy = { ...POWER, value: 'energy' };
    expect(await run(energy, { user: 1 })).toEqual({
      outputHandle: 'output',
      payload: {
        user: 1,
        shelly: {
          available: true,
          value: 1.5,
          unit: 'kWh',
          observedAt: expect.any(String),
          source: 'device_read',
          reason: null,
          capability: 'energy',
          deviceId: 7,
          component: SWITCH,
          deviceName: 'Saw',
        },
      },
    });
    status = { 'switch:0': { aenergy: { total: 2500 } } };
    expect((await run(energy)).payload.shelly.value).toBe(2.5);
  });

  it('passes an output that is off and a power of 0 on as values', async () => {
    status = { 'switch:0': { output: false, apower: 0 } };
    for (const [value, expected] of [
      ['output', false],
      ['power', 0],
    ]) {
      const { outputHandle, payload } = await run({ ...POWER, value });
      expect([outputHandle, payload.shelly.value]).toEqual(['output', expected]);
    }
  });

  it.each<[string, string, () => void]>([
    ['an offline device', 'device_unreachable', offline],
    ['a device that hangs', 'timeout', () => fetchMock.mockRejectedValue(new DOMException('late', 'TimeoutError'))],
    ['a missing part', 'not_reported', () => (status = {})],
    ['null', 'null_from_device', () => (status = { 'switch:0': { apower: null } })],
    ['an error', 'device_error', () => fetchMock.mockResolvedValue(answer({}, 429))],
    ['an unknown generation', 'generation_unknown', () => (devices = [device({ generation: null })])],
    ['a missing password', 'password_missing', () => (devices = [device({ authState: 'required' })])],
    [
      'a rejected password',
      'password_rejected',
      () => (devices = [device({ authState: 'required', adminPasswordState: 'rejected' })]),
    ],
    ['a password it asks for', 'password_missing', () => fetchMock.mockResolvedValue(answer({}, 401))],
  ])('continues on unavailable for %s, never with 0', async (_name, reason, arrange) => {
    arrange();
    const { outputHandle, payload } = await run(POWER);
    expect(outputHandle).toBe('unavailable');
    expect(payload.shelly).toMatchObject({ available: false, value: null, unit: 'W', reason });
  });

  it('gives no value for a Gen1 reading the meter calls invalid', async () => {
    devices = [device({ generation: 1 })];
    status = { relays: [{ ison: true }], meters: [{ power: 0, total: 0, is_valid: false }] };
    expect((await run(POWER)).payload.shelly).toMatchObject({ available: false, reason: 'invalid_reading' });
  });

  it('never passes on the value of an earlier node when it fails and the flow continues', async () => {
    devices = [];
    const earlier = { shelly: { available: true, value: 99 }, user: 1 };
    const { outputHandle, payload } = await run({ ...POWER, failureBehavior: 'log-and-continue' }, earlier);
    expect(outputHandle).toBe('output');
    expect(payload).toMatchObject({
      user: 1,
      shelly: { available: false, value: null, reason: 'device_unreachable', deviceId: 7 },
      flowError: { kind: 'node-failure', message: expect.stringContaining('no longer exists') },
    });
    expect((await run({ failureBehavior: 'log-and-continue' }, earlier)).payload.shelly).toBeNull();
    expect(warn).toHaveBeenCalled();
  });

  it('fails when the device was deleted, the node is not configured or the registry cannot be read', async () => {
    await expect(run({ deviceId: 7 })).rejects.toThrow('not configured');
    registry.findAdminPassword.mockRejectedValueOnce(new Error('database'));
    devices = [device({ authState: 'required', adminPasswordState: 'stored' })];
    await expect(run(POWER)).rejects.toThrow('database');
    devices = [];
    await expect(run(POWER)).rejects.toThrow('no longer exists');
  });
});
