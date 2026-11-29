import type { ResourceMeterRecord } from '@attraccess/application-models';
import { ScopedUnitOfWork } from '../../database/unit-of-work';
import { MeteringReadings } from './metering-readings';
import type { MeteringStore } from './metering-store.port';

const meter: ResourceMeterRecord = {
  id: 1,
  resourceId: 7,
  name: 'Energy',
  creditsPerUnit: 30,
  allocation: 'shared',
  lifetimeValue: '0',
  counterValue: null,
  latestObservedAt: null,
  archivedAt: null,
};

/** A machine with no running session: a pushed reading only moves the meter. */
const idleStore = (overrides: Partial<Record<keyof MeteringStore, jest.Mock>> = {}) =>
  ({
    findMeter: jest.fn().mockResolvedValue(meter),
    findRunningUsages: jest.fn().mockResolvedValue([]),
    findSessionLimit: jest.fn().mockResolvedValue(1),
    findMeterBoundaryAttempt: jest.fn().mockResolvedValue(null),
    findOperation: jest.fn().mockResolvedValue(null),
    findPendingSessionIds: jest.fn().mockResolvedValue([]),
    recordMeterObservation: jest.fn().mockResolvedValue(undefined),
    createOperation: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  }) as unknown as MeteringStore;

const reading = { kind: 'reading' as const, value: '2.5', mode: 'increment' as const };

describe('MeteringReadings announcing a new meter value', () => {
  const unitOfWork = new ScopedUnitOfWork<object>({ transaction: (work) => work({}) });

  it('announces it only after the unit of work committed', async () => {
    const observed = jest.fn();
    const readings = new MeteringReadings(idleStore(), unitOfWork, new Map(), observed);

    await unitOfWork.run(async (scope) => {
      await readings.report(7, 1, reading, scope);
      // A listener reading the meter now would still see the old value: the flow run's transaction is open.
      expect(observed).not.toHaveBeenCalled();
    });

    expect(observed).toHaveBeenCalledTimes(1);
    expect(observed).toHaveBeenCalledWith(7);
  });

  it('announces a reading that commits on its own', async () => {
    const observed = jest.fn();
    await new MeteringReadings(idleStore(), unitOfWork, new Map(), observed).report(7, 1, reading);
    expect(observed).toHaveBeenCalledWith(7);
  });

  it('announces nothing when the unit of work rolls back', async () => {
    const observed = jest.fn();
    const store = idleStore({ createOperation: jest.fn().mockRejectedValue(new Error('write failed')) });

    await expect(new MeteringReadings(store, unitOfWork, new Map(), observed).report(7, 1, reading)).rejects.toThrow(
      'write failed',
    );

    expect(store.recordMeterObservation).toHaveBeenCalled();
    expect(observed).not.toHaveBeenCalled();
  });
});
