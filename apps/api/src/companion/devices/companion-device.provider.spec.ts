import { resolve } from 'node:path';
import { COMPANION_PROVIDER } from './companion-description';
import { STARTUP_GRACE_MS } from './companion-device.provider';
import { CompanionRig } from './companion-rig.test-fixture';
import { CompanionEventType } from '../companion.types';
import type { DeviceObserver } from '@attraccess/plugins-backend-sdk';

const sdkLib = resolve(__dirname, '../../../../../libs/plugins-backend-sdk/src/lib');
const { runDeviceProviderContract } = require(resolve(sdkLib, 'plugin-devices-contract.test-cases')) as {
  runDeviceProviderContract: (name: string, createHarness: () => Promise<object>) => void;
};

runDeviceProviderContract('Companion', async () => {
  const { rig, id, deviceId } = await CompanionRig.create();
  await rig.connect(id);
  return {
    provider: rig.provider,
    deviceId,
    unknownDeviceId: '99',
    report: () => rig.app(id, 'Lightburn'),
    disconnect: () => rig.disconnect(id),
    reconnect: async () => void (await rig.connect(id)),
    stop: () => rig.provider.onModuleDestroy(),
  };
});

describe('CompanionDeviceProvider', () => {
  let rig: CompanionRig;
  let id: number;
  let deviceId: string;

  beforeEach(async () => {
    ({ rig, id, deviceId } = await CompanionRig.create());
  });

  afterEach(() => {
    rig.provider.onModuleDestroy();
    jest.useRealTimers();
  });

  const observer = () => {
    const calls: unknown[][] = [];
    const say =
      (kind: string) =>
      (...args: unknown[]) =>
        void calls.push([kind, ...args]);
    const spoken = Object.fromEntries(
      ['snapshot', 'settled', 'readings', 'health', 'event', 'device', 'interrupted'].map((kind) => [kind, say(kind)]),
    ) as unknown as DeviceObserver;
    return { calls, observer: spoken, kinds: () => calls.map(([kind]) => kind) };
  };
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const execute = (action: string) =>
    rig.provider.execute({
      deviceId,
      part: 'main',
      action,
      arguments: {},
      origin: 'flow',
      executionId: '00000000-0000-4000-8000-000000000001',
      correlationId: null,
      flow: null,
    });

  it('registers itself as ready, and leaves with the module', () => {
    expect(rig.registry.get(COMPANION_PROVIDER)).toMatchObject({ ready: true, provider: { name: 'Companion' } });
    rig.provider.onModuleDestroy();
    expect(rig.registry.get(COMPANION_PROVIDER)).toBeNull();
  });

  it('knows no device under an ID it never gave', async () => {
    for (const unknown of ['0', 'abc', '1.5', '99999999999', '4294967296', `0${deviceId}`]) {
      await expect(rig.provider.describe(unknown)).resolves.toBeNull();
    }
  });

  it('offers the PC with its states, events and filters', async () => {
    const [pc] = await rig.provider.list();
    expect(pc).toMatchObject({ id: deviceId, name: 'Laser PC' });
    expect(pc).not.toHaveProperty('link');
    const [part] = pc.parts;
    expect(part.states.map(({ key, type }) => [key, type])).toEqual([
      ['locked', 'boolean'],
      ['in_use', 'boolean'],
      ['foreground_app', 'text'],
    ]);
    expect(part.events.map(({ key, filters }) => [key, (filters ?? []).map((filter) => filter.key)])).toEqual([
      ['idle', []],
      ['active', []],
      ['foreground_app_changed', []],
      ['usb_device_connected', ['vendorId', 'productId']],
      ['usb_device_disconnected', ['vendorId', 'productId']],
    ]);
    expect(part.actions.map(({ key, confirms }) => [key, confirms])).toEqual([
      ['lock', false],
      ['unlock', false],
    ]);
  });

  it('is unknown until PCs had time to connect again after a start, then unreachable', async () => {
    rig.provider.onModuleDestroy();
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    rig.provider.onModuleInit();
    const health = async () => (await rig.provider.describe(deviceId))?.health;
    const { observer: spoken, calls } = observer();
    rig.provider.observe(deviceId, spoken);
    await tick();
    expect(await health()).toMatchObject({ state: 'unknown' });
    jest.advanceTimersByTime(STARTUP_GRACE_MS);
    expect(calls.at(-1)).toEqual(['health', { state: 'unreachable', reason: 'not_connected', since: null }]);
    await rig.connect(id);
    expect(await health()).toMatchObject({ state: 'reachable', reason: null, since: expect.any(String) });
    rig.disconnect(id);
    expect(await health()).toMatchObject({ state: 'unreachable', since: expect.any(String) });
  });

  it('stays connected while one of its connections is open', async () => {
    const { socket: old } = await rig.connect(id);
    const { told } = await rig.connect(id);
    await execute('lock');
    expect(told).toEqual([CompanionEventType.COMPANION_LOCK_PC]);
    rig.gateway.socketClosed(old);
    expect((await rig.provider.describe(deviceId))?.health.state).toBe('reachable');
  });

  it('does not count a connection that closed while the PC signed in', async () => {
    const { socket } = await rig.connect(id);
    rig.disconnect(id);
    rig.gateway.deviceConnected(socket, { id, locked: false });
    expect((await rig.provider.describe(deviceId))?.health.state).toBe('unreachable');
  });

  it('locks and unlocks a connected PC, and says that nobody confirms it', async () => {
    const { told } = await rig.connect(id);
    const { observer: spoken, calls } = observer();
    rig.provider.observe(deviceId, spoken);
    await tick();
    await expect(execute('lock')).resolves.toEqual({ outcome: 'sent', data: { delivered: true } });
    await expect(execute('unlock')).resolves.toEqual({ outcome: 'sent', data: { delivered: true } });
    expect(told).toEqual([CompanionEventType.COMPANION_LOCK_PC, CompanionEventType.COMPANION_UNLOCK_PC]);
    expect(
      calls.filter(([kind]) => kind === 'readings').map(([, changes, options]) => [changes, options]),
    ).toMatchObject([
      [[{ state: 'locked', reading: { value: true, quality: 'inferred' } }], { live: true }],
      [[{ state: 'locked', reading: { value: false } }], { live: true }],
    ]);
  });

  it('reports a PC that is not connected, and locks it when it connects', async () => {
    await expect(execute('lock')).resolves.toEqual({
      outcome: 'unreachable',
      reason: 'device_unreachable',
      data: { delivered: false },
    });
    expect((await rig.store.findDevice(id))?.locked).toBe(true);
    const { observer: spoken, calls } = observer();
    rig.provider.observe(deviceId, spoken);
    await tick();
    expect(calls.at(-1)).toEqual(['interrupted', 'device_unreachable']);
    await rig.connect(id);
    const [, , readings] = calls.at(-1) as [string, unknown, { state: string; reading: object }[]];
    expect(readings.find(({ state }) => state === 'locked')?.reading).toMatchObject({ available: true, value: true });
  });

  describe('of an iPad', () => {
    let ipad: number;
    beforeEach(async () => {
      ipad = (await rig.store.registerDevice({ name: 'Laser iPad', tokenHash: 'hash', platform: 'ipados' })).id;
    });

    it('is called an iPad and offers only the lock, which it confirms', async () => {
      expect((await rig.provider.describe(String(ipad)))?.kind).toEqual({ en: 'iPad', de: 'iPad' });
      expect((await rig.provider.describe(String(ipad)))?.parts).toEqual([
        {
          key: 'main',
          name: { en: 'iPad', de: 'iPad' },
          states: [expect.objectContaining({ key: 'locked' })],
          events: [],
          actions: [
            expect.objectContaining({ key: 'lock', confirms: true }),
            expect.objectContaining({ key: 'unlock', confirms: true }),
          ],
        },
      ]);
    });

    it('is no fault while its app is not open', async () => {
      expect((await rig.provider.describe(String(ipad)))?.health).toEqual({
        state: 'sleeping',
        reason: 'ipad_app_closed',
        since: null,
      });
      await expect(
        rig.provider.execute({ deviceId: String(ipad), part: 'main', action: 'lock' } as never),
      ).resolves.toMatchObject({ outcome: 'unreachable', reason: 'ipad_does_it_once_opened' });
    });

    it('shows it as locked only once it said so, and warns when it cannot be locked', async () => {
      const { calls, observer: seen } = observer();
      rig.provider.observe(String(ipad), seen);
      await tick();
      expect(calls.at(-1)).toEqual(['interrupted', 'ipad_app_closed']);
      await rig.connect(ipad);
      const [, , readings] = calls.at(-1) as [string, unknown, Array<{ reading: object }>];
      expect(readings).toEqual([expect.objectContaining({ state: 'locked' })]);
      expect(readings[0].reading).toMatchObject({ available: false, reason: 'not_reported' });

      rig.gateway.ipadReported(ipad, true);
      expect(calls.at(-1)).toMatchObject([
        'readings',
        [{ reading: { value: true, quality: 'good' } }],
        { live: false },
      ]);
      rig.gateway.ipadDescribed(ipad, false);
      expect(calls.at(-1)).toMatchObject(['device', { attention: [{ key: 'ipad_cannot_lock', severity: 'danger' }] }]);
    });
  });

  it('keeps the last values of a PC that left as the last known ones', async () => {
    await rig.connect(id);
    rig.app(id, 'Lightburn');
    rig.disconnect(id);
    const { observer: spoken, calls } = observer();
    rig.provider.observe(deviceId, spoken);
    await tick();
    const [, , readings] = calls[0] as [string, unknown, { state: string; reading: object }[]];
    expect(readings).toMatchObject([
      { state: 'locked', reading: { available: false, value: null, lastKnown: { value: false } } },
      { state: 'in_use', reading: { available: false, reason: 'device_unreachable', lastKnown: null } },
      {
        state: 'foreground_app',
        reading: { available: false, reason: 'device_unreachable', lastKnown: { value: 'Lightburn' } },
      },
    ]);
  });

  it('passes the events on with exactly what the PC sent', async () => {
    await rig.connect(id);
    const { observer: spoken, calls } = observer();
    rig.provider.observe(deviceId, spoken);
    // Said before the PC was looked up: it follows the first snapshot.
    rig.gateway.handleIdleEvent(id, { idleSeconds: 300, platform: 'win32' });
    await tick();
    rig.gateway.handleActiveEvent(id, { idleSeconds: 0 });
    rig.gateway.handleForegroundAppEvent(id, { appName: 'Lightburn', pid: 12 });
    const usb = { vendorId: 1133, productId: 50475, product: 'Receiver' };
    rig.gateway.handleUsbConnectedEvent(id, usb);
    rig.gateway.handleUsbDisconnectedEvent(id, usb);
    expect(calls[0][0]).toBe('snapshot');
    const events = calls.filter(([kind]) => kind === 'event').map(([, event]) => event);
    expect(events).toMatchObject([
      { event: 'idle', data: { idleSeconds: 300, platform: 'win32' } },
      { event: 'active', data: { idleSeconds: 0 } },
      { event: 'foreground_app_changed', data: { appName: 'Lightburn', pid: 12 } },
      { event: 'usb_device_connected', data: usb },
      { event: 'usb_device_disconnected', data: usb },
    ]);
  });

  it('takes the first report after connecting as no change, unless somebody used the PC since', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    const { observer: spoken, calls } = observer();
    await rig.connect(id);
    rig.provider.observe(deviceId, spoken);
    await tick();
    const reports = () =>
      calls
        .splice(0)
        .filter(([kind]) => kind === 'readings')
        .map(([, changes, options]) => [
          (changes as { reading: { value: unknown } }[])[0].reading.value,
          (options as { live: boolean }).live,
        ]);
    // Idle for longer than it is connected.
    jest.advanceTimersByTime(5_000);
    rig.gateway.handleIdleEvent(id, { idleSeconds: 900 });
    expect(reports()).toEqual([[false, false]]);
    rig.gateway.handleActiveEvent(id, { idleSeconds: 0 });
    expect(reports()).toEqual([[true, true]]);
    rig.disconnect(id);
    await rig.connect(id);
    jest.advanceTimersByTime(3_600_000);
    rig.gateway.handleIdleEvent(id, { idleSeconds: 300 });
    expect(reports()).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it('says that a PC was renamed or removed, and tells whoever lists the devices', async () => {
    const changes = jest.fn();
    rig.registry.onChange(({ kind }) => changes(kind));
    await rig.connect(id);
    const { observer: spoken, calls } = observer();
    rig.provider.observe(deviceId, spoken);
    await tick();
    await rig.provider.rename(deviceId, 'Desk PC');
    expect(calls.at(-1)).toEqual(['device', expect.objectContaining({ name: 'Desk PC' })]);
    await rig.provider.remove(deviceId);
    expect(calls.at(-1)).toEqual(['device', null]);
    expect(changes.mock.calls).toEqual([['changed'], ['changed'], ['changed']]);
  });

  it('renames a PC, tells it, and refuses a name another PC has', async () => {
    const { told } = await rig.connect(id);
    await rig.store.registerDevice({ name: 'CNC PC', tokenHash: 'hash' });

    await rig.provider.rename(deviceId, 'Desk PC');
    expect(await rig.provider.describe(deviceId)).toMatchObject({ name: 'Desk PC', renamable: true, removable: true });
    expect(told).toEqual([CompanionEventType.COMPANION_DEVICE_RENAMED]);

    await expect(rig.provider.rename(deviceId, 'CNC PC')).rejects.toMatchObject({
      status: 409,
      response: { text: { en: 'Another PC or iPad already has this name.' } },
    });
    expect((await rig.provider.describe(deviceId))?.name).toBe('Desk PC');
  });

  it('deletes a PC with its token and its connection, for those who may delete', async () => {
    const { socket } = await rig.connect(id);
    expect(rig.provider.permissions.remove).toEqual(['resources.delete']);

    await rig.provider.remove(deviceId);

    expect(rig.gateway.sockets.has(socket.id)).toBe(false);
    // A real socket ends only after the PC is gone; nothing is kept for it.
    rig.gateway.socketClosed(socket);
    expect((rig.provider as unknown as { pcs: Map<number, unknown> }).pcs.has(id)).toBe(false);
    expect(await rig.store.findDevice(id)).toBeNull();
    await expect(rig.provider.describe(deviceId)).resolves.toBeNull();
    await expect(rig.provider.remove(deviceId)).rejects.toMatchObject({ status: 404 });
    await expect(rig.provider.remove('abc')).rejects.toMatchObject({ status: 404 });
  });

  it('asks again when the PC could not be looked up', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    const { observer: spoken, kinds } = observer();
    jest.spyOn(rig.store, 'findDevice').mockRejectedValueOnce(new Error('No database'));
    rig.provider.observe(deviceId, spoken);
    await tick();
    expect(kinds()).toEqual(['interrupted']);
    jest.advanceTimersByTime(5_000);
    await tick();
    expect(kinds()).toEqual(['interrupted', 'snapshot', 'interrupted']);
  });
});
