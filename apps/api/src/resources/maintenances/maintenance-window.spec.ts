import { maintenanceWindowEnd } from './maintenance-window';

describe('maintenanceWindowEnd', () => {
  const now = new Date('2030-06-01T12:00:00Z');
  const at = (offsetMs: number) => new Date(now.getTime() + offsetMs);

  it('ends a finished maintenance at completedAt, not at its estimate', () => {
    expect(maintenanceWindowEnd({ endTime: at(3_600_000), completedAt: at(-60_000) }, now)).toEqual(at(-60_000));
    expect(maintenanceWindowEnd({ endTime: null, completedAt: at(-60_000) }, now)).toEqual(at(-60_000));
  });

  it('ends an unfinished maintenance at its estimate while the estimate is still ahead', () => {
    expect(maintenanceWindowEnd({ endTime: at(1), completedAt: null }, now)).toEqual(at(1));
  });

  it.each([
    ['no estimate', null],
    ['an estimate that has passed', at(-1)],
    ['an estimate of exactly now', now],
  ])('leaves an unfinished maintenance with %s open-ended', (_label, endTime) => {
    expect(maintenanceWindowEnd({ endTime, completedAt: null }, now)).toBeNull();
  });

  it('accepts serialized dates', () => {
    expect(maintenanceWindowEnd({ endTime: at(1000).toISOString() as never, completedAt: null }, now)).toEqual(
      at(1000),
    );
  });
});
