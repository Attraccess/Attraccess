import type { ResourceUsageExportRowDto } from '@attraccess/react-query-client';
import { describe, expect, it } from 'vitest';
import { groupResourceUsage } from './groupResourceUsage';
import type { OperatingDurationSummary } from './operating-duration';

const END = new Date('2026-09-02T00:00:00Z');
const USERS = {
  alice: { id: 3, username: 'alice', firstName: 'Alice', lastName: 'Adams' },
  bob: { id: 4, username: 'bob', firstName: 'Bob', lastName: 'Baker' },
};
const RESOURCES = { lathe: { id: 7, name: 'Lathe' }, mill: { id: 8, name: 'Mill' } };

let nextId = 1;
function session(
  user: keyof typeof USERS | null,
  resource: keyof typeof RESOURCES,
  startHour: number,
  minutes: number,
  extra: Partial<ResourceUsageExportRowDto> = {},
): ResourceUsageExportRowDto {
  const start = new Date(Date.UTC(2026, 8, 1, startHour));
  return {
    id: nextId++,
    resourceId: RESOURCES[resource].id,
    resource: RESOURCES[resource],
    userId: user ? USERS[user].id : null,
    user: user ? USERS[user] : null,
    userEmail: user ? `${user}@example.com` : null,
    startTime: start.toISOString(),
    endTime: new Date(start.getTime() + minutes * 60_000).toISOString(),
    usageInMinutes: minutes,
    ...extra,
  } as unknown as ResourceUsageExportRowDto;
}

const noOperatingData = { end: END, operatingDurations: undefined, attributedDurations: new Map() };

describe('groupResourceUsage', () => {
  it('gives one row per user and resource with summed durations, sorted by resource then user', () => {
    const rows = [
      session('bob', 'mill', 1, 30),
      session('alice', 'mill', 2, 10),
      session('bob', 'lathe', 3, 60),
      session('alice', 'lathe', 4, 15),
      session('alice', 'lathe', 6, 45),
      session('bob', 'mill', 8, 90),
    ];

    const grouped = groupResourceUsage(rows, noOperatingData);

    expect(grouped.map((row) => [row.id, row.sessionCount, row.usageInMinutes, row.sessionDurationMs])).toEqual([
      ['3:7', 2, 60, 60 * 60_000],
      ['4:7', 1, 60, 60 * 60_000],
      ['3:8', 1, 10, 10 * 60_000],
      ['4:8', 2, 120, 120 * 60_000],
    ]);
    expect(grouped[0]).toMatchObject({
      resource: RESOURCES.lathe,
      user: USERS.alice,
      userEmail: 'alice@example.com',
      firstStartTime: '2026-09-01T04:00:00.000Z',
      lastEndTime: '2026-09-01T06:45:00.000Z',
    });
  });

  it('counts a split session once, also when its first part is not loaded', () => {
    const first = session('alice', 'lathe', 1, 30);
    const continuation = session('alice', 'lathe', 1, 30, { previousUsageId: first.id });
    const orphan = session('bob', 'lathe', 2, 30, { previousUsageId: 999 });

    const grouped = groupResourceUsage([first, continuation, orphan], noOperatingData);

    expect(grouped.map((row) => [row.id, row.sessionCount, row.usageInMinutes])).toEqual([
      ['3:7', 1, 60],
      ['4:7', 1, 30],
    ]);
  });

  it('measures an open session up to the range end and leaves the last end empty', () => {
    const open = session('alice', 'lathe', 22, 0, { endTime: null });
    const finished = session('alice', 'lathe', 1, 30);

    const [row] = groupResourceUsage([finished, open], noOperatingData);

    expect(row.sessionDurationMs).toBe(30 * 60_000 + 2 * 60 * 60_000);
    expect(row.lastEndTime).toBeNull();
    expect(row.firstStartTime).toBe(finished.startTime);
  });

  it('sums attributed operating durations only where the resource has operating data', () => {
    const latheA = session('alice', 'lathe', 1, 30);
    const latheB = session('alice', 'lathe', 2, 30);
    const mill = session('alice', 'mill', 3, 30);
    const summary = (available: boolean): OperatingDurationSummary => ({
      operatingDataAvailable: available,
      isProvisional: false,
      attributions: [],
    });

    const grouped = groupResourceUsage([latheA, latheB, mill], {
      end: END,
      operatingDurations: { 7: summary(true), 8: summary(false) },
      attributedDurations: new Map([
        [
          7,
          new Map([
            [latheA.id, 1_000],
            [latheB.id, 2_000],
          ]),
        ],
      ]),
    });

    expect(grouped.map((row) => row.operatingDurationMs)).toEqual([3_000, '']);
  });

  it('keeps deleted users in one group per resource, after named users and nameless resources last', () => {
    const grouped = groupResourceUsage(
      [
        session(null, 'lathe', 1, 5),
        session(null, 'lathe', 2, 5),
        session('bob', 'lathe', 3, 5),
        session('alice', 'lathe', 4, 5, { resource: { id: 9, name: '' }, resourceId: 9 } as never),
      ],
      noOperatingData,
    );

    expect(grouped.map((row) => [row.id, row.sessionCount])).toEqual([
      ['4:7', 1],
      ['none:7', 2],
      ['3:9', 1],
    ]);
  });
});
