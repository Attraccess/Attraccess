import type { DeviceActionResult } from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  ResourceUsageLifecycleAbortedEvent,
  ResourceUsageSessionEndedEvent,
} from '../resources/usage/events/resource-usage.events';
import { COMPANION_DEVICE_STORE } from './companion-device.port';
import { CompanionGatewayService } from './companion-gateway.service';
import { CompanionEventType, type CompanionSocket } from './companion.types';
import { companionDescription } from './devices/companion-description';
import { FakeCompanionDeviceStore } from './fake-companion-device.store';
import { IPAD_ANSWER_MS } from './ipad-answer-time';
import { CompanionIpadLocks, IPAD_SYNC_MS } from './ipad-locks.service';

const CHANGE = 'session-change';
const NOT_OPEN = 'ipad_app_not_open';
const ONCE_OPENED = 'ipad_does_it_once_opened';

/** The app on the iPad: what it was told, and how it answers. */
class App {
  readonly told: Array<{ locked: boolean; commandId: string }> = [];
  readonly socket: CompanionSocket;

  constructor(
    readonly gateway: CompanionGatewayService,
    id: string,
  ) {
    this.socket = {
      id,
      deviceId: null,
      platform: 'ipados',
      sendEvent: (type: CompanionEventType, { commandId }: { commandId: string }) =>
        this.told.push({ locked: type === CompanionEventType.COMPANION_LOCK_PC, commandId }),
    } as unknown as CompanionSocket;
    gateway.sockets.set(id, this.socket);
  }

  get last() {
    return this.told.at(-1);
  }

  close(): void {
    this.gateway.socketClosed(this.socket);
  }
}

describe('CompanionIpadLocks', () => {
  let store: FakeCompanionDeviceStore;
  let gateway: CompanionGatewayService;
  let ipads: CompanionIpadLocks;
  let id: number;
  let opened: number;

  beforeEach(async () => {
    jest.useFakeTimers();
    for (const level of ['warn', 'error', 'log'] as const) jest.spyOn(Logger.prototype, level).mockImplementation();
    store = new FakeCompanionDeviceStore();
    gateway = new CompanionGatewayService(store);
    ipads = new CompanionIpadLocks(store, gateway);
    id = (await store.registerDevice({ name: 'Laser iPad', tokenHash: 'hash', platform: 'ipados' })).id;
    opened = 0;
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /** Somebody opens the app; it signs in and is told how it is meant to be. */
  async function open(): Promise<App> {
    const app = new App(gateway, `socket-${(opened += 1)}`);
    await ipads.signIn(app.socket, id, (state) => state && app.told.push(state));
    return app;
  }

  const answer = (app: App, result: 'locked' | 'unlocked' | 'refused', reason?: 'not_permitted' | 'override') =>
    ipads.answered(id, { commandId: app.last?.commandId as string, result, reason });

  /** The command, answered by the app or left alone until nobody waits any more. */
  async function command(
    locked: boolean,
    app: App | null,
    result?: 'locked' | 'unlocked' | 'refused',
    { changeId, reason }: { changeId?: string; reason?: 'not_permitted' | 'override' } = {},
  ): Promise<DeviceActionResult> {
    const outcome = ipads.command(id, locked, changeId);
    await jest.advanceTimersByTimeAsync(10);
    if (app && result) await answer(app, result, reason);
    await jest.advanceTimersByTimeAsync(IPAD_ANSWER_MS);
    return outcome;
  }

  const startChange = () => store.sessionChanges.set(CHANGE, new Map());
  async function endChange(committed: boolean) {
    store.endSessionChange(CHANGE, committed);
    if (!committed) await ipads.syncAll();
  }

  describe('the answer', () => {
    it.each([
      [true, 'locked' as const],
      [false, 'unlocked' as const],
    ])('counts only once the app gave it (locked: %s)', async (locked, result) => {
      const app = await open();
      const outcome = ipads.command(id, locked);
      const done = jest.fn();
      void outcome.then(done);
      await jest.advanceTimersByTimeAsync(IPAD_ANSWER_MS - 100);
      expect(done).not.toHaveBeenCalled();
      await answer(app, result);
      expect(await outcome).toMatchObject({ outcome: 'confirmed' });
    });

    it('asks at once to open the app when it is not open', async () => {
      startChange();
      expect(await ipads.command(id, true, CHANGE)).toMatchObject({ outcome: 'unreachable', reason: NOT_OPEN });
    });

    it('takes a connection that says nothing for an app that is not open, before the action runs out of time', async () => {
      const app = await open();
      startChange();
      const outcome = await command(true, app, undefined, { changeId: CHANGE });
      expect(outcome).toMatchObject({ outcome: 'unconfirmed', reason: NOT_OPEN });
      // A second is left for the rest of the action.
      const { actions } = companionDescription({ id, name: '', platform: 'ipados', canLock: null }, {} as never)
        .parts[0];
      for (const { timeoutSeconds } of actions)
        expect(IPAD_ANSWER_MS).toBeLessThanOrEqual((timeoutSeconds ?? 0) * 1000 - 1000);
    });

    it('says outside of a session change that the iPad does it later', async () => {
      expect(await ipads.command(id, true)).toMatchObject({ outcome: 'unreachable', reason: ONCE_OPENED });
      expect(await command(true, await open())).toMatchObject({ outcome: 'unconfirmed', reason: ONCE_OPENED });
    });

    it.each([
      ['not_permitted' as const, 'ipad_lock_not_permitted'],
      ['override' as const, 'ipad_override_active'],
      [undefined, 'ipad_lock_not_permitted'],
    ])('says why the iPad was not locked (%s)', async (reason, code) => {
      const app = await open();
      expect(await command(true, app, 'refused', { reason })).toMatchObject({ outcome: 'rejected', reason: code });
    });

    it('is not taken from another iPad, for an unknown command or for the opposite', async () => {
      const other = (await store.registerDevice({ name: 'Other', tokenHash: 'h', platform: 'ipados' })).id;
      const app = await open();
      const outcome = ipads.command(id, true);
      await jest.advanceTimersByTimeAsync(10);
      const commandId = app.last?.commandId as string;
      await ipads.answered(other, { commandId, result: 'locked' });
      await ipads.answered(id, { commandId: 'made-up', result: 'locked' });
      await ipads.answered(id, { commandId, result: 'unlocked' });
      await jest.advanceTimersByTimeAsync(IPAD_ANSWER_MS);
      expect(await outcome).toMatchObject({ outcome: 'unconfirmed' });
    });

    it('may come from an app that was opened while somebody waited', async () => {
      const dead = await open();
      const outcome = ipads.command(id, true);
      await jest.advanceTimersByTimeAsync(1_000);
      dead.close();
      const app = await open();
      expect(app.last?.locked).toBe(true);
      await answer(app, 'locked');
      expect(await outcome).toMatchObject({ outcome: 'confirmed' });
    });
  });

  describe('what the app is told when it connects after', () => {
    it('a stop that was refused, with the session still running: unlocked', async () => {
      startChange();
      await command(true, null, undefined, { changeId: CHANGE });
      await endChange(false);
      expect((await open()).last?.locked).toBe(false);
    });

    it('a session that ended anyway: locked', async () => {
      startChange();
      await command(true, null, undefined, { changeId: CHANGE });
      await endChange(true);
      expect((await open()).last?.locked).toBe(true);
    });

    it('a lock outside a session change: locked', async () => {
      await command(true, null);
      expect((await open()).last?.locked).toBe(true);
      await command(false, null);
      expect((await open()).last?.locked).toBe(false);
    });

    it('a crash during a stop: unlocked once the stop is taken back', async () => {
      startChange();
      await command(true, null, undefined, { changeId: CHANGE });
      // The server starts again and the app connects before the interrupted stop is cleaned up.
      gateway = new CompanionGatewayService(store);
      ipads = new CompanionIpadLocks(store, gateway);
      const app = await open();
      expect(app.last?.locked).toBe(true);
      await answer(app, 'locked');
      await endChange(false);
      expect(app.last?.locked).toBe(false);
    });
  });

  it('unlocks an iPad again at once when a later step refused the stop', async () => {
    const app = await open();
    startChange();
    expect(await command(true, app, 'locked', { changeId: CHANGE })).toMatchObject({ outcome: 'confirmed' });
    await endChange(false);
    expect(app.last?.locked).toBe(false);
    expect((await store.findDevice(id))?.locked).toBe(false);
  });

  it('locks an iPad again when the start was refused after it was unlocked', async () => {
    await store.setLocked(id, true);
    const app = await open();
    startChange();
    await command(false, app, 'unlocked', { changeId: CHANGE });
    await endChange(false);
    expect(app.last?.locked).toBe(true);
  });

  it('unlocks an iPad whose confirmation came too late', async () => {
    const app = await open();
    startChange();
    expect(await command(true, app, undefined, { changeId: CHANGE })).toMatchObject({ outcome: 'unconfirmed' });
    await endChange(false);
    expect(app.told.map(({ locked }) => locked)).toEqual([false, true, false]);
    // The late answer to the lock changes nothing: the unlock is on its way already.
    await ipads.answered(id, { commandId: app.told[1].commandId, result: 'locked' });
    expect((await store.findDevice(id))?.locked).toBe(false);
    expect(app.told).toHaveLength(3);
  });

  it('sends nothing for a session change that is over', async () => {
    const app = await open();
    await expect(ipads.command(id, true, 'gone')).rejects.toThrow('interrupted');
    expect(app.told).toHaveLength(1);
    // The iPad is not blocked by it.
    expect(await command(true, app, 'locked')).toMatchObject({ outcome: 'confirmed' });
  });

  it('forgets a lock the iPad refused, so that it is never stored as locked', async () => {
    const app = await open();
    await command(true, app, 'refused', { reason: 'not_permitted' });
    expect(await store.findDevice(id)).toMatchObject({ locked: false, canLock: false });
    await ipads.syncAll();
    expect(app.told).toHaveLength(2);
    // Set up properly since then.
    await command(true, app, 'locked');
    expect(await store.findDevice(id)).toMatchObject({ locked: true, canLock: true });
  });

  it('forgets a refused lock also when nobody answered the one before', async () => {
    const app = await open();
    await command(true, app);
    await command(true, app, 'refused', { reason: 'not_permitted' });
    expect(await store.findDevice(id)).toMatchObject({ locked: false, canLock: false });
  });

  it('keeps a lock that a newer command got through', async () => {
    const app = await open();
    void ipads.command(id, true);
    await jest.advanceTimersByTimeAsync(10);
    const first = app.last?.commandId as string;
    void ipads.command(id, true);
    await jest.advanceTimersByTimeAsync(10);
    await ipads.answered(id, { commandId: first, result: 'refused', reason: 'not_permitted' });
    await answer(app, 'locked');
    expect((await store.findDevice(id))?.locked).toBe(true);
  });

  it('still counts as locked when it refuses to open', async () => {
    await store.setLocked(id, true);
    const app = await open();
    await command(false, app, 'refused');
    expect(await store.findDevice(id)).toMatchObject({ locked: true, canLock: null });
  });

  it('tells the device page that a refused lock is none', async () => {
    const signals = jest.fn();
    gateway.onSignal(signals);
    await command(true, await open(), 'refused', { reason: 'override' });
    expect(signals).toHaveBeenLastCalledWith({ kind: 'reported', deviceId: id, locked: false });
  });

  it('closes the connection that the app lost when it opens a new one', async () => {
    const lost = await open();
    const close = jest.fn();
    Object.assign(lost.socket, { close });
    const app = await open();
    expect(close).toHaveBeenCalledTimes(1);
    expect(gateway.sockets.has(app.socket.id)).toBe(true);
  });

  describe('in the running server', () => {
    let module: TestingModule;

    beforeEach(async () => {
      module = await Test.createTestingModule({
        imports: [EventEmitterModule.forRoot()],
        providers: [CompanionIpadLocks, CompanionGatewayService, { provide: COMPANION_DEVICE_STORE, useValue: store }],
      }).compile();
      await module.init();
      gateway = module.get(CompanionGatewayService);
      ipads = module.get(CompanionIpadLocks);
    });
    afterEach(() => module.close());

    it.each([
      ['a session change is taken back', ResourceUsageLifecycleAbortedEvent.EVENT_NAME],
      ['a session ends', ResourceUsageSessionEndedEvent.EVENT_NAME],
      ['another instance crashed during it, a little later', null],
    ])('tells the iPad its state again when %s', async (_when, event) => {
      startChange();
      await store.setLocked(id, true, CHANGE);
      const app = await open();
      expect(app.last?.locked).toBe(true);
      store.endSessionChange(CHANGE, false);
      if (event) module.get(EventEmitter2).emit(event, {});
      await jest.advanceTimersByTimeAsync(event ? 10 : IPAD_SYNC_MS);
      expect(app.last?.locked).toBe(false);
    });
  });

  it('still wants a confirmed lock that the iPad lost later', async () => {
    const app = await open();
    await command(true, app, 'locked');
    await answer(app, 'refused', 'not_permitted');
    expect(await store.findDevice(id)).toMatchObject({ locked: true, canLock: false });
    expect((await open()).last?.locked).toBe(true);
  });

  it('does not take an iPad that was opened with the PIN for one that cannot be locked', async () => {
    const app = await open();
    await command(true, app, 'refused', { reason: 'override' });
    expect((await store.findDevice(id))?.canLock).toBeNull();
  });

  it('refuses an iPad that was deleted while it signed in', async () => {
    await store.deleteDevice(id);
    const app = new App(gateway, 'late');
    const welcome = jest.fn();
    await ipads.signIn(app.socket, id, welcome);
    expect(welcome).toHaveBeenCalledWith(null);
    expect(gateway.isConnected(id)).toBe(false);
  });
});
