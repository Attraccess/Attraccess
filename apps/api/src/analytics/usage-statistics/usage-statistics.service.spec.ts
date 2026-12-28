import { ValidationPipe } from '@nestjs/common';
import { MyUsageStatisticsQueryDto, UsageStatisticsQueryDto } from './dtos/usageStatisticsQuery.dto';
import type { UsageStatisticsReader, UsageStatisticsRecord } from './usage-statistics-reader.port';
import { UsageStatisticsService } from './usage-statistics.service';

const YEAR = { start: new Date('2025-12-31T23:00:00Z'), end: new Date('2026-12-31T22:59:59.999Z') };
const BERLIN = 'Europe/Berlin';

let nextId: number;
const record = (
  userId: number | null,
  start: string,
  minutes: number,
  overrides: Partial<UsageStatisticsRecord> = {},
): UsageStatisticsRecord => ({
  id: nextId++,
  previousUsageId: null,
  userId,
  resourceId: 1,
  supervisorUserId: null,
  startTime: new Date(start),
  endTime: new Date(new Date(start).getTime() + minutes * 60_000),
  ...overrides,
});

describe('UsageStatisticsService', () => {
  const reader = {
    findRecords: jest.fn(),
    countNewcomers: jest.fn(),
    countIntroductionsGiven: jest.fn(),
    countMaintenancesCompleted: jest.fn(),
    findActiveUsers: jest.fn(),
    findResourceNames: jest.fn(),
  } satisfies Record<keyof UsageStatisticsReader, jest.Mock>;
  const service = new UsageStatisticsService(reader);
  const user = (id: number) => ({ id, username: `user${id}`, firstName: null, lastName: null });

  beforeEach(() => {
    nextId = 1;
    jest.resetAllMocks();
    reader.findRecords.mockResolvedValue([]);
    reader.countNewcomers.mockResolvedValue(0);
    reader.countIntroductionsGiven.mockResolvedValue(new Map());
    reader.countMaintenancesCompleted.mockResolvedValue(new Map());
    // 9 is a deleted account
    reader.findActiveUsers.mockImplementation(
      async (ids: number[]) => new Map(ids.filter((id) => id !== 9).map((id) => [id, user(id)])),
    );
    reader.findResourceNames.mockImplementation(async (ids: number[]) => new Map(ids.map((id) => [id, `R${id}`])));
  });

  describe('getOverview', () => {
    // Already 1 July in Berlin, still 30 June in UTC
    beforeEach(() => jest.useFakeTimers({ now: new Date('2026-06-30T22:30:00Z') }));
    afterEach(() => jest.useRealTimers());

    it('adds up today and this year by the local calendar', async () => {
      reader.findRecords.mockResolvedValueOnce([
        record(1, '2025-12-31T22:59:00Z', 500),
        record(1, '2025-12-31T23:00:00Z', 60),
        record(2, '2026-06-30T21:59:00Z', 20, { resourceId: 2 }),
        record(2, '2026-06-30T22:00:00Z', 10, { resourceId: 2 }),
        record(3, '2026-06-30T22:10:00Z', 0, { endTime: null }),
      ]);

      expect(await service.getOverview(BERLIN)).toEqual({
        today: { sessions: 1, minutes: 10, activeMembers: 1 },
        year: { sessions: 3, minutes: 90, activeMembers: 2 },
        topResources: [
          { resourceId: 1, resourceName: 'R1', sessions: 1, minutes: 60 },
          { resourceId: 2, resourceName: 'R2', sessions: 2, minutes: 30 },
        ],
      });
    });

    it('reads only the records of the person it is for', async () => {
      await service.getOverview(BERLIN, 7);
      expect(reader.findRecords).toHaveBeenCalledWith({
        start: new Date('2025-12-31T00:00:00Z'),
        end: new Date('2026-06-30T22:30:00Z'),
        userId: 7,
      });
    });

    it('names the five machines with the most hours', async () => {
      reader.findRecords.mockResolvedValueOnce(
        [1, 2, 3, 4, 5, 6].map((id) => record(1, '2026-03-02T10:00:00Z', id * 10, { resourceId: id })),
      );
      const { topResources } = await service.getOverview(BERLIN);
      expect(topResources.map(({ resourceId }) => resourceId)).toEqual([6, 5, 4, 3, 2]);
    });
  });

  describe('getStatistics', () => {
    const query = { ...YEAR, timeZone: BERLIN };

    it('ranks members by hours and counts days and machines', async () => {
      reader.findRecords.mockResolvedValueOnce([
        record(1, '2026-03-02T10:00:00Z', 30),
        record(1, '2026-03-02T15:00:00Z', 30),
        record(1, '2026-03-03T10:00:00Z', 30, { resourceId: 2 }),
        record(2, '2026-03-03T10:00:00Z', 600),
      ]);

      const { members, resources, summary } = await service.getStatistics(query);

      expect(members).toEqual([
        { user: user(2), sessions: 1, minutes: 600, activeDays: 1, longestSessionMinutes: 600, resourcesUsed: 1 },
        { user: user(1), sessions: 3, minutes: 90, activeDays: 2, longestSessionMinutes: 30, resourcesUsed: 2 },
      ]);
      expect(resources.map(({ resourceName, members: people }) => [resourceName, people])).toEqual([
        ['R1', 2],
        ['R2', 1],
      ]);
      expect(summary).toMatchObject({ sessions: 4, minutes: 690, activeMembers: 2, resourcesUsed: 2 });
    });

    it('joins the parts of a session whose project was switched', async () => {
      const first = record(1, '2026-03-02T10:00:00Z', 60);
      const second = record(1, '2026-03-02T11:00:00Z', 60, { previousUsageId: first.id });
      const third = record(1, '2026-03-02T12:00:00Z', 30, { previousUsageId: second.id });
      reader.findRecords.mockResolvedValueOnce([first, second, third]);

      const { summary, longestSessions } = await service.getStatistics(query);

      expect(summary.sessions).toBe(1);
      expect(longestSessions).toHaveLength(1);
      expect(longestSessions[0]).toMatchObject({ minutes: 150, startTime: first.startTime });
    });

    it('leaves out a session whose last part is still running', async () => {
      const first = record(1, '2026-03-02T10:00:00Z', 60);
      const running = record(1, '2026-03-02T11:00:00Z', 0, { previousUsageId: first.id, endTime: null });
      reader.findRecords.mockResolvedValueOnce([
        first,
        running,
        record(2, '2026-03-02T10:00:00Z', 0, { endTime: null }),
        record(3, '2026-03-02T10:00:00Z', 30),
      ]);

      const { summary, members } = await service.getStatistics(query);

      expect(summary).toMatchObject({ sessions: 1, minutes: 30, activeMembers: 1 });
      expect(members.map((member) => member.user.id)).toEqual([3]);
    });

    it('leaves out sessions longer than the limit, measured over all their parts', async () => {
      const first = record(1, '2026-03-02T10:00:00Z', 20 * 60);
      reader.findRecords
        .mockResolvedValueOnce([
          first,
          record(1, '2026-03-03T06:00:00Z', 5 * 60, { previousUsageId: first.id }),
          record(2, '2026-03-02T10:00:00Z', 24 * 60),
        ])
        .mockResolvedValueOnce([record(1, '2025-03-02T10:00:00Z', 100 * 60)]);

      const { summary, members } = await service.getStatistics({ ...query, maxSessionHours: 24 });

      expect(members.map((member) => member.user.id)).toEqual([2]);
      expect(summary).toMatchObject({ sessions: 1, minutes: 24 * 60, previous: { sessions: 0 } });
    });

    it('keeps deleted accounts in the totals but not in the rankings', async () => {
      reader.findRecords.mockResolvedValueOnce([
        record(9, '2026-03-02T10:00:00Z', 60),
        record(null, '2026-03-02T10:00:00Z', 60),
        record(1, '2026-03-02T10:00:00Z', 10),
      ]);

      const { summary, members, longestSessions } = await service.getStatistics(query);

      expect(summary).toMatchObject({ sessions: 3, minutes: 130 });
      expect(members.map((member) => member.user.id)).toEqual([1]);
      expect(longestSessions.map((session) => session.user.id)).toEqual([1]);
    });

    it('lists who introduced, supervised and maintained, most helpful first', async () => {
      reader.findRecords.mockResolvedValueOnce([record(1, '2026-03-02T10:00:00Z', 60, { supervisorUserId: 3 })]);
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
      expect(summary).toMatchObject({ introductions: 4, maintenances: 4 });
    });

    it('uses the time zone of the caller for months, weekdays and hours', async () => {
      // 23:30 UTC on 28 February, a Saturday, is 00:30 on Sunday 1 March in Berlin
      reader.findRecords.mockResolvedValueOnce([record(1, '2026-02-28T23:30:00Z', 60)]);

      const { months, weekdayHours } = await service.getStatistics(query);

      expect(months).toHaveLength(12);
      expect([months[0].month, months[11].month]).toEqual(['2026-01', '2026-12']);
      expect(months.filter((month) => month.sessions > 0)).toEqual([{ month: '2026-03', sessions: 1, minutes: 60 }]);
      expect(weekdayHours).toEqual([{ weekday: 7, hour: 0, sessions: 1 }]);
    });

    it('compares with the equally long range right before, without overlap', async () => {
      reader.findRecords.mockResolvedValueOnce([]).mockResolvedValueOnce([record(1, '2025-05-01T10:00:00Z', 45)]);

      const { summary } = await service.getStatistics({ ...query, resourceGroupId: 5 });

      expect(summary.previous).toEqual({ sessions: 1, minutes: 45, activeMembers: 1 });
      const [, [previous]] = reader.findRecords.mock.calls;
      expect(previous.resourceGroupId).toBe(5);
      expect(previous.end.getTime()).toBe(YEAR.start.getTime() - 1);
      expect(previous.end.getTime() - previous.start.getTime()).toBe(YEAR.end.getTime() - YEAR.start.getTime());
    });
  });

  describe('getMyStatistics', () => {
    const query = { ...YEAR, timeZone: BERLIN };
    /** The caller (1) with 100 minutes and `others` people with 10, 20, 30, ... minutes. */
    const community = (others: number) => [
      record(1, '2026-03-02T10:00:00Z', 100),
      ...Array.from({ length: others }, (_, index) =>
        record(index + 900, '2026-03-02T10:00:00Z', (index + 1) * 10, { resourceId: 77 }),
      ),
    ];

    it('compares the caller with everybody else', async () => {
      reader.findRecords.mockResolvedValue([...community(5), record(950, '2026-03-02T10:00:00Z', 1000)]);

      const statistics = await service.getMyStatistics(1, query);

      expect(statistics).toMatchObject({ sessions: 1, minutes: 100, activeDays: 1, longestSessionMinutes: 100 });
      expect(statistics.community).toEqual({
        // 7 people, a median of 40 minutes, and 5 of 6 others (83 %) with fewer minutes: all rounded
        activeMembersAtLeast: 5,
        medianSessions: 1,
        medianMinutes: 60,
        moreMinutesThanPercent: 80,
        moreSessionsThanPercent: 0,
      });
    });

    it('does not reveal one more session of somebody else', async () => {
      reader.findRecords.mockResolvedValueOnce(community(6));
      const before = await service.getMyStatistics(1, query);
      reader.findRecords.mockResolvedValueOnce([...community(6), record(900, '2026-03-05T10:00:00Z', 5)]);

      expect((await service.getMyStatistics(1, query)).community).toEqual(before.community);
    });

    it('never contains names, ids or machines of other people', async () => {
      reader.findRecords.mockResolvedValue(community(5));

      const statistics = await service.getMyStatistics(1, query);

      expect(statistics.resources).toEqual([{ resourceId: 1, resourceName: 'R1', sessions: 1, minutes: 100 }]);
      expect(reader.findActiveUsers).not.toHaveBeenCalled();
      expect(reader.findResourceNames).toHaveBeenCalledWith([1]);
      expect(JSON.stringify(statistics)).not.toMatch(/user|R77|\b9\d\d\b/i);
    });

    it('leaves out the comparison when fewer than five others were active', async () => {
      reader.findRecords.mockResolvedValue(community(4));

      expect((await service.getMyStatistics(1, query)).community).toBeNull();
    });

    it('leaves out the comparison for a range shorter than a month', async () => {
      reader.findRecords.mockResolvedValue(community(20));
      const from = (days: number) => ({
        start: new Date('2026-02-01T00:00:00Z'),
        end: new Date(new Date('2026-02-01T00:00:00Z').getTime() + days * 86_400_000 - 1),
        timeZone: 'UTC',
      });

      expect((await service.getMyStatistics(1, from(27))).community).toBeNull();
      expect((await service.getMyStatistics(1, from(28))).community).not.toBeNull();
    });

    it('shows the community to somebody without a session', async () => {
      reader.findRecords.mockResolvedValue(community(6).slice(1));

      const statistics = await service.getMyStatistics(1, query);

      expect(statistics).toMatchObject({ sessions: 0, minutes: 0, longestSessionMinutes: 0, resources: [] });
      expect(statistics.community).toMatchObject({ activeMembersAtLeast: 5, moreMinutesThanPercent: 0 });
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

  it('reads dates, the time zone and the optional group', async () => {
    expect(await parse(valid)).toMatchObject({ start: new Date(valid.start), timeZone: BERLIN });
    expect(await parse({ ...valid, resourceGroupId: '4' })).toMatchObject({ resourceGroupId: 4 });
  });

  it('drops a group from the query of the own statistics', async () => {
    expect(await parse({ ...valid, resourceGroupId: '4' }, MyUsageStatisticsQueryDto)).not.toHaveProperty(
      'resourceGroupId',
    );
  });

  it.each([
    ['a reversed range', { ...valid, end: '2025-01-01T00:00:00Z' }],
    ['more than ten years', { ...valid, start: '2000-01-01T00:00:00Z' }],
    ['an unknown time zone', { ...valid, timeZone: 'Mars/Olympus' }],
    ['a missing time zone', { start: valid.start, end: valid.end }],
    ['an invalid date', { ...valid, start: 'yesterday' }],
  ])('refuses %s', async (_name, value) => {
    await expect(parse(value)).rejects.toThrow();
  });
});
