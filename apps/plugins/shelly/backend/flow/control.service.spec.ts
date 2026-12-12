import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { ShellyDeviceApiService } from '../communication/device-api.service';
import { ShellyHttpClient } from '../communication/http-client';
import { DeviceCredentialsService } from '../devices/credentials/service';
import type { DeviceRegistryService } from '../devices/registry/service';
import type { ShellyDevice } from '../devices/registry/storage';
import { createShellyControlNode } from './control-node';
import { EDITOR_STATUS_TIMEOUT_MS, ShellyFlowControlService } from './control.service';
import { ShellyControlError } from './errors';

const secrets = {
  encrypt: (plain: string) => `enc(${plain})`,
  decrypt: (cipher: string) => cipher.replace(/^enc\((.*)\)$/, '$1'),
};

const device = (overrides: Partial<ShellyDevice> = {}): ShellyDevice =>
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
let storedPassword: { encrypted: string; username: string } | null;
const registry = {
  list: jest.fn(async () => devices),
  findById: jest.fn(async (id: number) => devices.find((candidate) => candidate.id === id) ?? null),
  findAdminPassword: jest.fn(async () => storedPassword),
  markAdminPasswordRejected: jest.fn(),
  updateAuthState: jest.fn(),
};
const fetchMock = jest.fn();
let service: ShellyFlowControlService;

const json = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, headers: new Headers(), json: async () => body }) as unknown as Response;
const challenge = (header: string) =>
  ({
    ok: false,
    status: 401,
    headers: new Headers({ 'WWW-Authenticate': header }),
    json: async () => ({}),
  }) as unknown as Response;
const DIGEST = 'Digest qop="auth", realm="shelly", nonce="1", algorithm=SHA-256';

const node = (data: Record<string, unknown>) => ({ id: 'n1', type: 'plugin.shelly.control', data });
const switchNode = (action: string, extra: Record<string, unknown> = {}) =>
  node({ deviceId: 7, component: { kind: 'switch', id: 0 }, action, ...extra });

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock.mockReset();
  global.fetch = fetchMock as typeof fetch;
  devices = [device()];
  storedPassword = null;
  const http = new ShellyHttpClient();
  const api = new ShellyDeviceApiService(http);
  const credentials = new DeviceCredentialsService(
    { secrets } as unknown as PluginContext,
    registry as unknown as DeviceRegistryService,
    api,
  );
  service = new ShellyFlowControlService(registry as unknown as DeviceRegistryService, credentials, http, api);
});

describe('Shelly control: switching', () => {
  it.each([
    ['on', { id: 0, on: true }, { was_on: false }, true],
    ['off', { id: 0, on: false }, { was_on: true }, false],
  ])('Gen2+ %s sends Switch.Set and reports the new state', async (action, body, reply, on) => {
    fetchMock.mockResolvedValueOnce(json(reply));
    const result = await service.execute(switchNode(action), { user: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://192.0.2.7/rpc/Switch.Set',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(body) }),
    );
    expect(result).toEqual({
      payload: { user: 1, shelly: { deviceId: 7, component: { kind: 'switch', id: 0 }, action, on } },
      outputHandle: 'output',
    });
  });

  it('Gen2+ toggle sends Switch.Toggle and reports the opposite of was_on', async () => {
    fetchMock.mockResolvedValueOnce(json({ was_on: true }));
    const result = await service.execute(switchNode('toggle'), {});
    expect(fetchMock).toHaveBeenCalledWith(
      'http://192.0.2.7/rpc/Switch.Toggle',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ id: 0 }) }),
    );
    expect(result.payload).toMatchObject({ shelly: { on: false } });
  });

  it.each(['on', 'off', 'toggle'])('Gen1 %s calls /relay/<id>?turn= and reports ison', async (action) => {
    devices = [device({ generation: 1 })];
    fetchMock.mockResolvedValueOnce(json({ ison: action !== 'off' }));
    const result = await service.execute(node({ deviceId: 7, component: { kind: 'switch', id: 1 }, action }), {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `http://192.0.2.7/relay/1?turn=${action}`,
      expect.objectContaining({ method: 'GET' }),
    );
    expect(result.payload).toMatchObject({ shelly: { on: action !== 'off' } });
  });

  it('authenticates with the stored password: Gen1 Basic, Gen2+ Digest', async () => {
    storedPassword = { encrypted: 'enc(pw)', username: 'admin' };
    devices = [device({ id: 7, authState: 'required' }), device({ id: 8, generation: 1, authState: 'required' })];
    fetchMock.mockResolvedValueOnce(challenge(DIGEST)).mockResolvedValueOnce(json({ was_on: false }));
    await service.execute(switchNode('on'), {});
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toMatch(/^Digest username="admin"/);

    fetchMock.mockResolvedValueOnce(challenge('Basic realm="shelly"')).mockResolvedValueOnce(json({ ison: true }));
    await service.execute(node({ deviceId: 8, component: { kind: 'switch', id: 0 }, action: 'on' }), {});
    expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe(
      `Basic ${Buffer.from('admin:pw').toString('base64')}`,
    );
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe('Shelly control: failures', () => {
  const failure = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ShellyControlError);
    return error as ShellyControlError;
  };

  it('an unreachable device is a transport failure, sent once', async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error('fetch failed'), { cause: { code: 'EHOSTUNREACH' } }));
    const error = await failure(service.execute(switchNode('toggle'), {}));
    expect(error.reason).toBe('unreachable');
    expect(service.failureKind(error)).toBe('transport-dispatch');
    // A toggle is not idempotent: never retried.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a request without an answer in time is an acknowledgement timeout, sent once', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));
    const error = await failure(service.execute(switchNode('toggle'), {}));
    expect(error.reason).toBe('timeout');
    // The device may have switched: the run must not read this as "never sent".
    expect(service.failureKind(error)).toBe('acknowledgement-timeout');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a protected device without a stored password fails without being called', async () => {
    devices = [device({ authState: 'required' })];
    const error = await failure(service.execute(switchNode('on'), {}));
    expect(error.reason).toBe('password-missing');
    expect(service.failureKind(error)).toBe('controller-rejection');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a rejected password fails and is marked rejected', async () => {
    storedPassword = { encrypted: 'enc(old)', username: 'admin' };
    devices = [device({ authState: 'required' })];
    fetchMock.mockResolvedValueOnce(challenge(DIGEST)).mockResolvedValueOnce(challenge(DIGEST));
    const error = await failure(service.execute(switchNode('on'), {}));
    expect(error.reason).toBe('password-rejected');
    expect(registry.markAdminPasswordRejected).toHaveBeenCalledWith(7, 'enc(old)');
  });

  it('a device that turned auth on reports the missing password', async () => {
    fetchMock.mockResolvedValueOnce(challenge(DIGEST));
    expect((await failure(service.execute(switchNode('on'), {}))).reason).toBe('password-missing');
  });

  it('a device deleted from the registry fails the node', async () => {
    devices = [];
    const error = await failure(service.execute(switchNode('on'), {}));
    expect(error.reason).toBe('device-deleted');
    expect(service.failureKind(error)).toBe('node-failure');
  });

  it('a device of unknown generation is not guessed at', async () => {
    devices = [device({ generation: null })];
    expect((await failure(service.execute(switchNode('on'), {}))).reason).toBe('generation-unknown');
  });

  it('an output the device does not have is named as such', async () => {
    fetchMock.mockResolvedValueOnce(json({ code: -105 }, 500)).mockResolvedValueOnce(json({ 'switch:0': {} }));
    const error = await failure(
      service.execute(node({ deviceId: 7, component: { kind: 'switch', id: 3 }, action: 'on' }), {}),
    );
    expect(error).toMatchObject({ reason: 'no-such-component', message: 'Shelly device "Saw" has no Switch 3.' });
    // The second call reads the status; the action is never sent again.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe('http://192.0.2.7/rpc/Shelly.GetStatus');
  });

  it('another device error keeps its message', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 500)).mockResolvedValueOnce(json({ 'switch:0': {} }));
    const error = await failure(service.execute(switchNode('on'), {}));
    expect(error).toMatchObject({ reason: 'device-error', message: expect.stringContaining('HTTP 500') });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe('http://192.0.2.7/rpc/Shelly.GetStatus');
  });

  describe('Gen1', () => {
    beforeEach(() => {
      devices = [device({ generation: 1 })];
    });

    it('an unreachable device is a transport failure, sent once', async () => {
      fetchMock.mockRejectedValue(Object.assign(new TypeError('fetch failed'), { cause: { code: 'EHOSTUNREACH' } }));
      const error = await failure(service.execute(switchNode('toggle'), {}));
      expect([error.reason, service.failureKind(error)]).toEqual(['unreachable', 'transport-dispatch']);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('a protected device without a stored password fails without being called', async () => {
      devices = [device({ generation: 1, authState: 'required' })];
      expect((await failure(service.execute(switchNode('on'), {}))).reason).toBe('password-missing');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a relay the device does not have is named as such', async () => {
      fetchMock.mockResolvedValueOnce(json({}, 404)).mockResolvedValueOnce(json({ relays: [{ ison: false }] }));
      const error = await failure(
        service.execute(node({ deviceId: 7, component: { kind: 'switch', id: 2 }, action: 'on' }), {}),
      );
      expect(error).toMatchObject({ reason: 'no-such-component', message: 'Shelly device "Saw" has no Switch 2.' });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[0][0]).toBe('http://192.0.2.7/relay/2?turn=on');
      expect(fetchMock.mock.calls[1][0]).toBe('http://192.0.2.7/status');
    });
  });

  it('an incomplete node is not configured', async () => {
    expect((await failure(service.execute(node({ deviceId: 7, action: 'on' }), {}))).reason).toBe('not-configured');
    expect(service.failureKind(new Error('other'))).toBe('node-failure');
  });

  it('honours the failure behaviour, fail-flow by default', () => {
    for (const behavior of ['fail-flow', 'failure-output', 'log-and-continue']) {
      expect(service.failureBehavior({ failureBehavior: behavior })).toBe(behavior);
    }
    expect(service.failureBehavior({})).toBe('fail-flow');
    expect(service.failureBehavior({ failureBehavior: 'retry' })).toBe('fail-flow');
  });
});

interface SchemaProperty {
  oneOf?: { const: unknown; title: string; translations?: unknown }[];
  default?: unknown;
  description?: string;
  properties?: Record<string, SchemaProperty>;
}
const editor = async (config: Record<string, unknown>) =>
  (await service.schema(config, 'editor')) as {
    properties: Record<string, SchemaProperty>;
    preview: { value: string }[];
  };

describe('Shelly control: configuration', () => {
  it('accepts a complete node', async () => {
    expect(await service.validateConfig(switchNode('toggle', { failureBehavior: 'failure-output' }).data)).toEqual([]);
  });

  it('refuses a missing device, component or action, an unknown kind or behaviour', async () => {
    const errors = await service.validateConfig({ component: { kind: 'dimmer', id: 0 }, failureBehavior: 'retry' });
    expect(errors.map((error) => error.field)).toEqual(['deviceId', 'component', 'action', 'failureBehavior']);
    const wrongAction = await service.validateConfig({
      deviceId: 7,
      component: { kind: 'switch', id: 0 },
      action: 'dim',
    });
    expect(wrongAction).toEqual([{ field: 'action', message: 'Select an action.' }]);
  });

  it('refuses a device that is not in the registry', async () => {
    expect(await service.validateConfig({ ...switchNode('on').data, deviceId: 99 })).toEqual([
      { field: 'deviceId', message: 'The Shelly device no longer exists.' },
    ]);
  });

  it('offers the devices, the outputs the device reports and the actions', async () => {
    devices = [device(), device({ id: 8, name: 'Lathe', model: null, generation: 1 })];
    fetchMock.mockResolvedValueOnce(json({ 'switch:0': {}, 'switch:1': {}, 'input:0': {} }));
    const schema = await editor({ deviceId: 7 });
    expect(fetchMock).toHaveBeenCalledWith('http://192.0.2.7/rpc/Shelly.GetStatus', expect.anything());
    expect(schema.properties.deviceId.oneOf).toEqual([
      { const: 7, title: 'Saw (SNSW-001P16EU)' },
      { const: 8, title: 'Lathe' },
    ]);
    expect(schema.properties.component.properties?.kind.default).toBe('switch');
    expect(schema.properties.component.properties?.id.oneOf?.map((entry) => entry.const)).toEqual([0, 1]);
    expect(schema.properties.action.oneOf?.map((entry) => entry.const)).toEqual(['on', 'off', 'toggle']);
    expect(schema.preview.map((row) => row.value)).toEqual(['Saw', 'Not selected', 'Not selected']);
  });

  it('lists Gen1 relays by index', async () => {
    devices = [device({ generation: 1 })];
    fetchMock.mockResolvedValueOnce(json({ relays: [{ ison: false }, { ison: true }] }));
    const schema = await editor({ deviceId: 7 });
    expect(fetchMock).toHaveBeenCalledWith('http://192.0.2.7/status', expect.anything());
    expect(schema.properties.component.properties?.id.oneOf).toHaveLength(2);
  });

  it('keeps the saved output while the device cannot be read', async () => {
    fetchMock.mockRejectedValueOnce(new Error('fetch failed'));
    const schema = await editor(switchNode('on', { component: { kind: 'switch', id: 2 } }).data);
    const id = schema.properties.component.properties?.id;
    expect(id?.oneOf).toEqual([{ const: 2, title: 'Switch 2', translations: { de: { title: 'Schalter 2' } } }]);
    expect(id?.description).toMatch(/cannot be read/);
  });

  it('reads the device for the editor with a short timeout', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    fetchMock.mockResolvedValueOnce(json({ 'switch:0': {} }));
    await editor({ deviceId: 7 });
    expect(timeout).toHaveBeenCalledWith(EDITOR_STATUS_TIMEOUT_MS);
    expect(EDITOR_STATUS_TIMEOUT_MS).toBe(3000);
    timeout.mockRestore();
  });

  it('says so when the saved device was deleted from the registry', async () => {
    const schema = await editor({ ...switchNode('on').data, deviceId: 99 });
    const id = schema.properties.component.properties?.id as SchemaProperty & {
      translations: { de: { description: string } };
    };
    expect(fetchMock).not.toHaveBeenCalled();
    expect(id.oneOf?.map((entry) => entry.const)).toEqual([0]);
    expect(id.description).toBe('The device was deleted from the registry: only the saved choice is shown.');
    expect(id.translations.de.description).toMatch(/aus der Registrierung entfernt/);
    const device = schema.properties.deviceId as SchemaProperty;
    expect(device.oneOf?.at(-1)).toMatchObject({ const: 99, title: '#99 (deleted)' });
    expect(device.description).toBe('The saved device was deleted from the registry. Choose another device.');
  });

  it('keeps a saved output the device no longer reports, marked as such', async () => {
    fetchMock.mockResolvedValueOnce(json({ 'switch:0': {} }));
    const schema = await editor(switchNode('on', { component: { kind: 'switch', id: 2 } }).data);
    const id = schema.properties.component.properties?.id as SchemaProperty & {
      translations: { de: { description: string } };
    };
    expect(id.oneOf).toEqual([
      { const: 0, title: 'Switch 0', translations: { de: { title: 'Schalter 0' } } },
      {
        const: 2,
        title: 'Switch 2 (not on the device)',
        translations: { de: { title: 'Schalter 2 (nicht am Gerät)' } },
      },
    ]);
    expect(id.description).toBe('The device no longer reports this output.');
    expect(id.translations.de.description).toBe('Das Gerät meldet diesen Ausgang nicht mehr.');
  });

  it('builds the canvas preview from the registry only', async () => {
    const schema = (await service.schema(switchNode('toggle').data, 'preview')) as {
      preview: { value: string; translations: { de: { value: string } } }[];
    };
    expect(fetchMock).not.toHaveBeenCalled();
    expect(schema.preview.map((row) => [row.value, row.translations.de.value])).toEqual([
      ['Saw', 'Saw'],
      ['Switch 0', 'Schalter 0'],
      ['Toggle', 'Umschalten'],
    ]);
  });

  it('defines a generic control node with a failure output', () => {
    const definition = createShellyControlNode(() => service);
    expect(definition).toMatchObject({
      type: 'plugin.shelly.control',
      label: 'Shelly control',
      inputs: ['input'],
      outputs: ['output', 'failure'],
      isOutput: true,
      flowScopes: ['resource', 'global'],
    });
    expect(definition.getFailureBehavior?.({ failureBehavior: 'log-and-continue' })).toBe('log-and-continue');
  });
});
