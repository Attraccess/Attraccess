import { offlineSnapshot, type PrinterSnapshot } from '../contract';
import { SnapshotPublisher } from './snapshot';

describe('snapshot publisher', () => {
  const setup = (patch: Partial<PrinterSnapshot> = {}) => {
    const told: PrinterSnapshot[] = [];
    const publisher = new SnapshotPublisher(offlineSnapshot(), (next) => told.push(next));
    const first: PrinterSnapshot = { ...offlineSnapshot(), online: true, state: 'printing', progress: 10, ...patch };
    publisher.publish(first);
    return { told, publisher, first };
  };

  it('keeps small changes to itself, and still knows them', () => {
    const { told, publisher, first } = setup({ remainingSeconds: 600, elapsedSeconds: 1, measuredGrams: 1.01 });
    const temperatures = { ...first.temperatures, nozzle: 210.2 };
    publisher.publish({ ...first, temperatures });
    publisher.publish({
      ...first,
      temperatures: { ...temperatures, nozzle: 209.9 },
      remainingSeconds: 590,
      elapsedSeconds: 11,
      measuredGrams: 1.02,
      diagnostics: { wifi: '-41dBm' },
    });
    expect(told).toHaveLength(2);
    expect(publisher.value.elapsedSeconds).toBe(11);
    publisher.publish({ ...first, temperatures, progress: 11 });
    expect(told).toHaveLength(3);
  });

  it('ends a running print before the printer counts as away', () => {
    const { told, publisher } = setup();
    publisher.away(new Set(['files']));
    expect(told.slice(1).map(({ online, state }) => [online, state])).toEqual([
      [true, 'failed'],
      [false, 'failed'],
    ]);
    publisher.away(new Set(['files']));
    expect(told).toHaveLength(3);
  });

  it('says nothing about a job when an idle printer goes away', () => {
    const { told, publisher } = setup({ state: 'idle' });
    publisher.away(new Set());
    expect(told.slice(1).map(({ online, state }) => [online, state])).toEqual([[false, 'idle']]);
  });
});
