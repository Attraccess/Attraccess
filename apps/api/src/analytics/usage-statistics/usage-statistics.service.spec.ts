import { ValidationPipe } from '@nestjs/common';
import { licenseStub } from '../../license/license-stub.test-fixture';
import {
  MyUsageStatisticsQueryDto,
  UsageOverviewQueryDto,
  UsageStatisticsQueryDto,
} from './dtos/usageStatisticsQuery.dto';
import type { UsageBreakdown, UsageStatisticsReader } from './usage-statistics-reader.port';
import { UsageStatisticsService } from './usage-statistics.service';

// What the figures count is covered on real PostgreSQL in typeorm-usage-statistics-reader.persistence.spec.ts.

const YEAR = { start: new Date('2025-12-31T23:00:00Z'), end: new Date('2026-12-31T22:59:59.999Z') };
const BERLIN = 'Europe/Berlin';

const breakdown = (overrides: Partial<UsageBreakdown> = {}): UsageBreakdown => ({
  totals: {
    sessions: 0,
    minutes: 0,
    activeMembers: 0,
    resourcesUsed: 0,
    activeDays: 0,
    longestSessionMinutes: 0,
  },
  users: [],
  resources: [],
  months: [],
  weekdayHours: [],
  supervised: [],
  longestSessions: [],
  ...overrides,
});
const usageOf = (userId: number, minutes: number) => ({
  userId,
  sessions: 1,
  minutes,
  activeDays: 1,
  longestSessionMinutes: minutes,
  resourcesUsed: 1,
});

describe('UsageStatisticsService', () => {
  const reader = {
    findBreakdown: jest.fn(),
    findFigures: jest.fn(),
    findUserFigures: jest.fn(),
    findOverview: jest.fn(),
    countNewcomers: jest.fn(),
    countIntroductionsGiven: jest.fn(),
    countMaintenancesCompleted: jest.fn(),
    findActiveUsers: jest.fn(),
    findResourceNames: jest.fn(),
  } satisfies Record<keyof UsageStatisticsReader, jest.Mock>;
  const license = licenseStub();
  const service = new UsageStatisticsService(reader, license.service);
  const user = (id: number) => ({ id, username: `user${id}`, firstName: null, lastName: null });
  const query = { ...YEAR, timeZone: BERLIN };
  /** The person (1) with 100 minutes and `others` people with 10, 20, 30, ... minutes. */
  const everybody = (others: number) => [
    { userId: 1, sessions: 1, minutes: 100 },
    ...Array.from({ length: others }, (_, index) => ({
      userId: index + 900,
      sessions: 1,
      minutes: (index + 1) * 10,
    })),
  ];

  beforeEach(() => {
    jest.resetAllMocks();
    license.missing.clear();
    license.failure = undefined;
    reader.findBreakdown.mockResolvedValue(breakdown());
    reader.findFigures.mockResolvedValue({ sessions: 0, minutes: 0, activeMembers: 0 });
    reader.findUserFigures.mockResolvedValue(everybody(5));
    reader.countNewcomers.mockResolvedValue(2);
    reader.countIntroductionsGiven.mockResolvedValue(new Map());
    reader.countMaintenancesCompleted.mockResolvedValue(new Map());
    // 9 is a deleted account
    reader.findActiveUsers.mockImplementation(
      async (ids: number[]) => new Map(ids.filter((id) => id !== 9).map((id) => [id, user(id)])),
    );
    reader.findResourceNames.mockImplementation(async (ids: number[]) => new Map(ids.map((id) => [id, `R${id}`])));
  });

  describe('the anonymous comparison', () => {
    it('compares the one selected person with everybody else, rounded', async () => {
      reader.findUserFigures.mockResolvedValue([...everybody(5), { userId: 950, sessions: 1, minutes: 1000 }]);

      const { community } = await service.getStatistics(query, [1]);

      expect(community).toEqual({
        // 7 people, a median of 40 minutes, and 5 of 6 others (83 %) with fewer minutes: all rounded
        activeMembersAtLeast: 5,
        medianSessions: 1,
        medianMinutes: 60,
        moreMinutesThanPercent: 80,
        moreSessionsThanPercent: 0,
      });
      expect(reader.findUserFigures).toHaveBeenCalledWith({ start: YEAR.start, end: YEAR.end });
    });

    it('does not reveal one more session of somebody else', async () => {
      const before = await service.getStatistics(query, [1]);
      reader.findUserFigures.mockResolvedValue(
        everybody(5).map((person) => (person.userId === 900 ? { ...person, sessions: 2, minutes: 15 } : person)),
      );

      expect((await service.getStatistics(query, [1])).community).toEqual(before.community);
    });

    it('is left out when fewer than five others were active', async () => {
      reader.findUserFigures.mockResolvedValue(everybody(4));

      expect((await service.getStatistics(query, [1])).community).toBeNull();
    });

    it('is shown to somebody without a session', async () => {
      reader.findUserFigures.mockResolvedValue(everybody(6).slice(1));

      const { community } = await service.getStatistics(query, [1]);

      expect(community).toMatchObject({ activeMembersAtLeast: 5, moreMinutesThanPercent: 0 });
    });

    it.each([
      ['nobody is selected', query, undefined],
      ['two people are selected', query, [1, 2]],
      ['the selected account does not exist', query, [9]],
      ['a resource is filtered', { ...query, resourceIds: [1] }, [1]],
      ['a group is filtered', { ...query, resourceGroupId: 1 }, [1]],
      ['the session length is filtered', { ...query, maxSessionHours: 48 }, [1]],
      [
        'the range is shorter than 28 days',
        { start: new Date('2026-02-01Z'), end: new Date('2026-02-27T23:59:59.999Z'), timeZone: 'UTC' },
        [1],
      ],
    ])('is left out, and nobody else is read, when %s', async (_name, value, userIds) => {
      const { community } = await service.getStatistics(value, userIds);

      expect(community).toBeNull();
      if (userIds?.[0] !== 9) expect(reader.findUserFigures).not.toHaveBeenCalled();
    });

    it('is left out when most of the range is still to come', async () => {
      const hours = (count: number) => new Date(Date.now() + count * 3_600_000);

      const future = await service.getStatistics({ start: hours(-2), end: hours(28 * 24), timeZone: 'UTC' }, [1]);
      expect(future.community).toBeNull();
      expect(reader.findUserFigures).not.toHaveBeenCalled();

      // 28 days that end tonight, asked for shortly after midnight
      const today = await service.getStatistics({ start: hours(-27 * 24), end: hours(24), timeZone: 'UTC' }, [1]);
      expect(today.community).not.toBeNull();
    });

    it('appears from 28 days', async () => {
      const month = { start: new Date('2026-02-01Z'), end: new Date('2026-02-28T23:59:59.999Z'), timeZone: 'UTC' };

      expect((await service.getStatistics(month, [1])).community).not.toBeNull();
    });
  });

  it('passes the filters on and compares with the equally long range right before, without overlap', async () => {
    reader.findFigures.mockResolvedValue({ sessions: 1, minutes: 45, activeMembers: 1 });

    const { summary } = await service.getStatistics(
      { ...query, resourceGroupId: 5, resourceIds: [3], maxSessionHours: 24 },
      [2, 2, 4],
    );

    expect(summary.previous).toEqual({ sessions: 1, minutes: 45, activeMembers: 1 });
    const [[scope]] = reader.findBreakdown.mock.calls;
    expect(scope).toEqual({ ...YEAR, resourceGroupId: 5, resourceIds: [3], userIds: [2, 4], maxSessionHours: 24 });
    const [[previous]] = reader.findFigures.mock.calls;
    expect(previous).toMatchObject({ resourceGroupId: 5, resourceIds: [3], userIds: [2, 4], maxSessionHours: 24 });
    expect(previous.end.getTime()).toBe(YEAR.start.getTime() - 1);
    expect(previous.end.getTime() - previous.start.getTime()).toBe(YEAR.end.getTime() - YEAR.start.getTime());
  });

  it('counts newcomers only for everybody', async () => {
    expect((await service.getStatistics(query)).summary.newcomers).toBe(2);
    expect((await service.getStatistics(query, [1])).summary.newcomers).toBeNull();
    expect(reader.countNewcomers).toHaveBeenCalledTimes(1);
  });

  it('lists selected people without a session with zeros, but no deleted or unknown accounts', async () => {
    reader.findBreakdown.mockResolvedValue(breakdown({ users: [usageOf(2, 30)] }));

    const { members } = await service.getStatistics(query, [1, 2, 9]);

    expect(members.map(({ user: member, minutes }) => [member.id, minutes])).toEqual([
      [2, 30],
      [1, 0],
    ]);
  });

  it('keeps deleted accounts and sessions without one out of the rankings', async () => {
    reader.findBreakdown.mockResolvedValue(
      breakdown({ users: [usageOf(9, 60), { ...usageOf(1, 40), userId: null }, usageOf(1, 10)] }),
    );

    expect((await service.getStatistics(query)).members.map((member) => member.user.id)).toEqual([1]);
  });

  it('lists who introduced, supervised and maintained, most helpful first', async () => {
    reader.findBreakdown.mockResolvedValue(breakdown({ supervised: [{ userId: 3, sessions: 1 }] }));
    reader.countIntroductionsGiven.mockResolvedValue(new Map([[2, 4]]));
    reader.countMaintenancesCompleted.mockResolvedValue(
      new Map<number | null, number>([
        [2, 1],
        [null, 3],
      ]),
    );

    const { helpers, summary } = await service.getStatistics(query);

    expect(helpers).toEqual([
      { user: user(2), introductions: 4, supervisedSessions: 0, maintenances: 1 },
      { user: user(3), introductions: 0, supervisedSessions: 1, maintenances: 0 },
    ]);
    expect(summary).toMatchObject({ introductions: 4, supervisedSessions: 1, maintenances: 4 });
  });

  it('names and counts no maintenances while the maintenance module is missing', async () => {
    reader.countIntroductionsGiven.mockResolvedValue(new Map([[2, 4]]));
    reader.countMaintenancesCompleted.mockResolvedValue(new Map([[3, 5]]));
    license.missing.add('maintenance');

    const { helpers, summary } = await service.getStatistics(query);

    expect(helpers).toEqual([{ user: user(2), introductions: 4, supervisedSessions: 0, maintenances: 0 }]);
    expect(summary).toMatchObject({ introductions: 4, maintenances: 0 });
    expect(reader.countMaintenancesCompleted).not.toHaveBeenCalled();
  });

  it('fails instead of reporting no maintenances when the license check itself fails', async () => {
    license.failure = new Error('database is away');
    await expect(service.getStatistics(query)).rejects.toThrow('database is away');
  });

  it('lists every month of the range', async () => {
    reader.findBreakdown.mockResolvedValue(breakdown({ months: [{ month: '2026-03', sessions: 1, minutes: 60 }] }));

    const { months } = await service.getStatistics(query);

    expect(months).toHaveLength(12);
    expect([months[0].month, months[11].month]).toEqual(['2026-01', '2026-12']);
    expect(months.filter((month) => month.sessions > 0)).toEqual([{ month: '2026-03', sessions: 1, minutes: 60 }]);
  });

  describe('getOverview', () => {
    // Already 1 January in Berlin, still the old year in UTC
    beforeEach(() => jest.useFakeTimers({ now: new Date('2026-12-31T23:30:00Z') }));
    afterEach(() => jest.useRealTimers());

    it('reads from the start of the local year and names the resources', async () => {
      const none = { sessions: 0, minutes: 0, activeMembers: 0 };
      reader.findOverview.mockResolvedValue({
        today: none,
        year: none,
        topResources: [{ resourceId: 4, minutes: 60 }],
      });

      const { topResources } = await service.getOverview(BERLIN, 7);

      expect(topResources).toEqual([{ resourceId: 4, resourceName: 'R4', minutes: 60 }]);
      expect(reader.findOverview).toHaveBeenCalledWith({
        start: new Date('2026-12-31T00:00:00Z'),
        now: new Date('2026-12-31T23:30:00Z'),
        timeZone: BERLIN,
        userId: 7,
        resourceLimit: 5,
      });
    });
  });
});

describe('statistics query validation', () => {
  // The options of the global pipe in main.bootstrap.ts
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  });
  const valid = { start: '2026-01-01T00:00:00Z', end: '2026-02-01T00:00:00Z', timeZone: BERLIN };
  const parse = (value: object, metatype: new () => object = UsageStatisticsQueryDto) =>
    pipe.transform(value, { type: 'query', metatype });

  it('reads dates, the time zone and the optional filters', async () => {
    expect(await parse(valid)).toMatchObject({ start: new Date(valid.start), timeZone: BERLIN });
    expect(await parse({ ...valid, resourceGroupId: '4', userIds: '7', resourceIds: ['1', '2'] })).toMatchObject({
      resourceGroupId: 4,
      userIds: [7],
      resourceIds: [1, 2],
    });
  });

  it('reads a time zone PostgreSQL knows only without a summer time as a region', async () => {
    expect(await parse({ ...valid, timeZone: 'CET' })).toMatchObject({ timeZone: 'Europe/Brussels' });
    expect(await parse({ timeZone: 'EET' }, UsageOverviewQueryDto)).toMatchObject({ timeZone: 'Europe/Athens' });
  });

  it('drops the selection of people from the query of the own statistics', async () => {
    const parsed = await parse({ ...valid, userIds: '7', resourceIds: '3' }, MyUsageStatisticsQueryDto);

    expect(parsed).not.toHaveProperty('userIds');
    expect(parsed).toMatchObject({ resourceIds: [3] });
  });

  it.each([
    ['a reversed range', { ...valid, end: '2025-01-01T00:00:00Z' }],
    ['more than ten years', { ...valid, start: '2000-01-01T00:00:00Z' }],
    ['a year far in the future', { ...valid, start: '9998-01-01T00:00:00Z', end: '9999-12-31T00:00:00Z' }],
    ['a year before 1970', { ...valid, start: '0998-01-01T00:00:00Z', end: '0999-12-31T00:00:00Z' }],
    ['a session length beyond the longest range', { ...valid, maxSessionHours: '10000000000000' }],
    ['an empty selection of people', { ...valid, userIds: '' }],
    ['an unknown time zone', { ...valid, timeZone: 'Mars/Olympus' }],
    ['an offset instead of a time zone', { ...valid, timeZone: '+01:00' }],
    ['a missing time zone', { start: valid.start, end: valid.end }],
    ['an invalid date', { ...valid, start: 'yesterday' }],
    ['a user id that is not a number', { ...valid, userIds: ['1', 'x'] }],
    ['a resource id of zero', { ...valid, resourceIds: '0' }],
    ['an id beyond the database', { ...valid, userIds: '3000000000' }],
    ['more than 100 resources', { ...valid, resourceIds: Array.from({ length: 101 }, (_, i) => String(i + 1)) }],
  ])('refuses %s', async (_name, value) => {
    await expect(parse(value)).rejects.toThrow();
  });
});
