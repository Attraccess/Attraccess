import { ConflictException } from '@nestjs/common';
import { sessionRow, controllerRow } from '../rows.test-utils';
import { createWagoTestStorage } from '../storage/testing';
import { WagoDeviceLock } from './device-lock';
import { WagoControllerBusyError } from './model';

const FINGERPRINT = 'SHA256:fixture';

describe('one operation at a time on a controller', () => {
  const test = () => {
    const storage = createWagoTestStorage();
    const wago = {
      releaseRegistration: jest.fn(async () => true),
      assertRemovableWithoutManualRevocation: jest.fn(async () => undefined),
      revokeEnrollmentById: jest.fn(async () => undefined),
    };
    const managed = {
      assertRemovable: jest.fn(async () => undefined),
      decommission: jest.fn(async () => undefined),
      retire: jest.fn(async () => undefined),
      forgetAccess: jest.fn(async () => undefined),
    };
    const lock = new WagoDeviceLock(storage as never, wago as never, managed as never);
    return { ...storage, wago, managed, lock };
  };
  type Fixture = ReturnType<typeof test>;
  let fixture: Fixture;
  let steps: string[];
  let removeEntry: jest.Mock;

  async function register(over: { trustState?: string; setups?: string[]; access?: boolean } = {}) {
    const { tables } = fixture;
    await tables.controllers.insert(
      controllerRow({ id: 1, hardwareId: 'cc100-fixture', trustState: over.trustState ?? 'claimed' }),
    );
    for (const state of over.setups ?? ['completed'])
      await tables.commissioningSessions.insert(sessionRow({ state, enrollmentId: 7 }));
    if (over.access ?? true)
      await tables.managedAccess.insert({
        sessionId: 1,
        controllerId: 1,
        host: '10.0.0.5',
        fingerprint: FINGERPRINT,
        token: 'fixture',
        state: 'managed',
        encryptedCredentials: 'sealed',
        keyFingerprint: 'fixture',
      });
  }
  const remove = (force = false) => fixture.lock.remove(1, removeEntry, force, {} as never);
  const setups = () => fixture.tables.commissioningSessions.count({});

  beforeEach(() => {
    fixture = test();
    steps = [];
    removeEntry = jest.fn(async () => (steps.push('remove'), 'cc100-fixture'));
    for (const [name, mock] of Object.entries({ ...fixture.managed, ...fixture.wago }))
      (mock as jest.Mock).mockImplementation(async () => void steps.push(name));
  });

  it('checks the broker, resets the device, and only then deletes the entry and its records', async () => {
    await register();
    await remove();
    expect(steps).toEqual([
      'assertRemovable',
      'assertRemovableWithoutManualRevocation',
      'decommission',
      'remove',
      'retire',
      'revokeEnrollmentById',
      'forgetAccess',
    ]);
    expect(await setups()).toBe(0);
    expect(await fixture.tables.deviceOperations.get(FINGERPRINT)).toMatchObject({ owner: null });
  });

  it('keeps the entry and its records when the device could not be reset', async () => {
    await register();
    fixture.managed.decommission.mockRejectedValue(new ConflictException('not reachable'));
    await expect(remove()).rejects.toThrow('not reachable');
    expect(removeEntry).not.toHaveBeenCalled();
    expect(await setups()).toBe(1);
    expect(await fixture.tables.deviceOperations.get(FINGERPRINT)).toMatchObject({ owner: null });
  });

  it.each(['assertRemovable', 'assertRemovableWithoutManualRevocation'] as const)(
    'does not touch the device when %s refuses',
    async (check) => {
      await register();
      ({ ...fixture.managed, ...fixture.wago })[check].mockRejectedValue(new ConflictException('refused'));
      await expect(remove()).rejects.toThrow('refused');
      expect(fixture.managed.decommission).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['forced', 'claimed', true],
    ['of a controller that was never registered', 'untrusted', false],
  ])('leaves the device alone and keeps its access for a removal %s', async (_case, trustState, force) => {
    await register({ trustState });
    await remove(force);
    expect(fixture.managed.decommission).not.toHaveBeenCalled();
    expect(fixture.managed.forgetAccess).not.toHaveBeenCalled();
    expect(fixture.managed.retire).toHaveBeenCalledWith(1);
    expect(removeEntry).toHaveBeenCalled();
  });

  it('asks to force the removal of a controller Attraccess has no setup record of', async () => {
    await register({ setups: [], access: false });
    await expect(remove()).rejects.toThrow();
    expect(removeEntry).not.toHaveBeenCalled();
    await remove(true);
    expect(removeEntry).toHaveBeenCalled();
  });

  it('refuses while the controller is being set up or another operation holds it', async () => {
    await register({ setups: ['running'] });
    await expect(remove()).rejects.toBeInstanceOf(WagoControllerBusyError);
    await expect(fixture.lock.operate(1, async () => undefined)).rejects.toBeInstanceOf(WagoControllerBusyError);
    await fixture.tables.commissioningSessions.update({ id: 1 }, { state: 'completed' });
    let second: Promise<unknown> | undefined;
    await fixture.lock.operate(1, async (guard) => {
      await guard.assertOwned();
      second = remove();
      await expect(second).rejects.toBeInstanceOf(WagoControllerBusyError);
    });
    expect(steps).toEqual([]);
    await remove();
    expect(removeEntry).toHaveBeenCalledTimes(1);
  });

  it('stops an operation that lost the controller', async () => {
    await register();
    await expect(
      fixture.lock.operate(1, async (guard) => {
        await fixture.tables.deviceOperations.update({ fingerprint: FINGERPRINT }, { owner: 'another instance' });
        await guard.assertOwned();
      }),
    ).rejects.toThrow('ownership lost');
  });
});
