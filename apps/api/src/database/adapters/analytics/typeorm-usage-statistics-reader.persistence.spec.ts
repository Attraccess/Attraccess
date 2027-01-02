import {
  Resource,
  ResourceGroup,
  ResourceIntroduction,
  ResourceIntroductionHistoryItem,
  ResourceMaintenance,
  ResourceUsage,
  User,
} from '@attraccess/database-entities';
import { IntroductionHistoryAction, ResourceType, ResourceUsageAction } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { UsageStatisticsService } from '../../../analytics/usage-statistics/usage-statistics.service';
import { licenseStub } from '../../../license/license-stub.test-fixture';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmUsageStatisticsReader } from './typeorm-usage-statistics-reader';

jest.setTimeout(60_000);

describe('usage statistics on real PostgreSQL', () => {
  let source: DataSource;
  let reader: TypeOrmUsageStatisticsReader;
  let service: UsageStatisticsService;
  const at = (iso: string) => new Date(`2026-09-${iso}Z`);
  const scope = { start: at('10T00:00:00'), end: at('19T23:59:59.999') };
  const query = { ...scope, timeZone: 'UTC' };
  const LASER = 1;
  const PRINTER = 2;
  const PRINTING = 1;
  const [ALICE, BOB, CAROL] = [1, 2, 3];

  const usage = (userId: number | null, resourceId: number, start: Date, end: Date | null, extra = {}) =>
    ({
      userId,
      resourceId,
      usageAction: ResourceUsageAction.Usage,
      isFinalized: true,
      startTime: start,
      endTime: end,
      ...extra,
    }) as ResourceUsage;
  const save = (...rows: ResourceUsage[]) => source.getRepository(ResourceUsage).save(rows);
  /** A session split by a project switch at every time between the first and the last. */
  const split = async (userId: number, resourceId: number, times: (Date | null)[], extra = {}) => {
    const [start] = times;
    let previous: ResourceUsage | undefined;
    for (let part = 0; part + 1 < times.length; part += 1) {
      [previous] = await save(
        usage(userId, resourceId, times[part] as Date, times[part + 1], {
          previousUsageId: previous?.id ?? null,
          sessionStartTime: previous ? start : null,
          ...extra,
        }),
      );
    }
  };

  beforeEach(async () => {
    source = await createTestDataSource();
    reader = new TypeOrmUsageStatisticsReader(
      source.getRepository(ResourceUsage),
      source.getRepository(ResourceIntroductionHistoryItem),
      source.getRepository(ResourceMaintenance),
      source.getRepository(User),
      source.getRepository(Resource),
    );
    service = new UsageStatisticsService(reader, licenseStub().service);
    await source.getRepository(User).save([
      { username: 'alice', email: 'alice@example.test', firstName: 'Alice', lastName: 'A' },
      { username: 'bob', email: 'bob@example.test' },
      { username: 'carol', email: 'carol@example.test' },
    ]);
    const [, printer] = await source.getRepository(Resource).save([
      { name: 'Laser', type: ResourceType.Machine },
      { name: 'Printer', type: ResourceType.Machine },
    ]);
    await source.getRepository(ResourceGroup).save({ name: '3D printing', resources: [printer] });
  });

  afterEach(() => closeTestDataSource(source));

  it('counts finished sessions that started in the range, with their full length', async () => {
    await save(
      usage(BOB, LASER, at('15T08:00:00'), at('15T09:00:00'), { supervisorUserId: ALICE }),
      usage(ALICE, PRINTER, at('10T00:00:00'), at('25T00:00:00')),
      // running, a door action, pending, before and after the range
      usage(CAROL, LASER, at('16T08:00:00'), null),
      usage(ALICE, LASER, at('12T08:00:00'), at('12T08:01:00'), { usageAction: ResourceUsageAction.DoorUnlock }),
      usage(ALICE, LASER, at('13T08:00:00'), at('13T09:00:00'), { isFinalized: false, lifecyclePending: true }),
      usage(ALICE, LASER, at('09T23:59:59'), at('11T00:00:00')),
      usage(ALICE, LASER, at('20T00:00:00'), at('20T01:00:00')),
    );

    const { summary, members, longestSessions, helpers } = await service.getStatistics(query);

    expect(summary).toMatchObject({ sessions: 2, minutes: 15 * 24 * 60 + 60, activeMembers: 2, resourcesUsed: 2 });
    expect(members.map(({ user, minutes }) => [user.id, minutes])).toEqual([
      [ALICE, 15 * 24 * 60],
      [BOB, 60],
    ]);
    expect(longestSessions[0]).toMatchObject({ resourceName: 'Printer', startTime: at('10T00:00:00') });
    expect(helpers).toEqual([expect.objectContaining({ supervisedSessions: 1 })]);
  });

  it('counts a split session once, keeps it together at both ends and leaves it out while it runs', async () => {
    // started before the range
    await split(ALICE, LASER, [at('09T20:00:00'), at('10T08:00:00'), at('10T20:00:00')]);
    // ends after it
    await split(ALICE, LASER, [at('19T20:00:00'), at('20T08:00:00'), at('20T09:00:00'), at('20T20:00:00')]);
    await split(BOB, LASER, [at('12T10:00:00'), at('12T11:00:00'), null]);

    const { summary, longestSessions } = await service.getStatistics(query);

    expect(summary).toMatchObject({ sessions: 1, minutes: 24 * 60, activeMembers: 1 });
    expect(longestSessions).toEqual([expect.objectContaining({ minutes: 24 * 60, startTime: at('19T20:00:00') })]);
  });

  it('measures the session length limit over all parts, also in the range before', async () => {
    await split(ALICE, LASER, [at('12T00:00:00'), at('12T20:00:00'), at('13T01:00:00')]);
    await save(
      usage(BOB, LASER, at('12T10:00:00'), at('13T10:00:00')),
      usage(BOB, LASER, at('01T10:00:00'), at('07T10:00:00')),
    );

    const { summary, members } = await service.getStatistics({ ...query, maxSessionHours: 24 });

    expect(members.map((member) => member.user.id)).toEqual([BOB]);
    expect(summary).toMatchObject({ sessions: 1, minutes: 24 * 60, previous: { sessions: 0 } });
  });

  it('keeps deleted accounts in the totals but not in the rankings', async () => {
    await save(
      usage(CAROL, LASER, at('12T10:00:00'), at('12T11:00:00')),
      usage(null, LASER, at('12T10:00:00'), at('12T11:00:00')),
      usage(ALICE, LASER, at('12T10:00:00'), at('12T10:10:00')),
    );
    await source.getRepository(User).softDelete(CAROL);

    const { summary, members, longestSessions } = await service.getStatistics(query);

    expect(summary).toMatchObject({ sessions: 3, minutes: 130, activeMembers: 2 });
    expect(members.map((member) => member.user.id)).toEqual([ALICE]);
    expect(longestSessions.map((session) => session.user.id)).toEqual([ALICE]);
  });

  it('counts days, resources and people once, and ranks members and resources by hours', async () => {
    await save(
      usage(ALICE, LASER, at('12T10:00:00'), at('12T10:30:00')),
      usage(ALICE, LASER, at('12T15:00:00'), at('12T15:30:00')),
      usage(ALICE, PRINTER, at('13T10:00:00'), at('13T10:30:00')),
      usage(BOB, PRINTER, at('13T10:00:00'), at('13T20:00:00')),
    );

    const { summary, members, resources } = await service.getStatistics(query);

    expect(summary).toMatchObject({
      sessions: 4,
      activeMembers: 2,
      resourcesUsed: 2,
      activeDays: 2,
      longestSessionMinutes: 600,
    });
    expect(members.map(({ user, ...figures }) => [user.id, figures])).toEqual([
      [BOB, { sessions: 1, minutes: 600, activeDays: 1, longestSessionMinutes: 600, resourcesUsed: 1 }],
      [ALICE, { sessions: 3, minutes: 90, activeDays: 2, longestSessionMinutes: 30, resourcesUsed: 2 }],
    ]);
    expect(resources.map(({ resourceName, ...figures }) => [resourceName, figures])).toEqual([
      ['Printer', { resourceId: PRINTER, sessions: 2, minutes: 630, members: 2, longestSessionMinutes: 600 }],
      ['Laser', { resourceId: LASER, sessions: 2, minutes: 60, members: 1, longestSessionMinutes: 30 }],
    ]);
  });

  it('lists the ten longest sessions, longest first', async () => {
    const minutes = Array.from({ length: 11 }, (_, index) => 10 + index);
    await save(...minutes.map((length) => usage(ALICE, LASER, at('12T10:00:00'), at(`12T10:${length}:00`))));

    const { longestSessions } = await service.getStatistics(query);

    expect(longestSessions.map((session) => session.minutes)).toEqual(minutes.slice(1).reverse());
  });

  describe('with a selection of people', () => {
    beforeEach(async () => {
      await save(
        usage(ALICE, LASER, at('12T10:00:00'), at('12T11:00:00')),
        usage(BOB, LASER, at('13T10:00:00'), at('13T10:30:00'), { supervisorUserId: ALICE }),
        usage(BOB, PRINTER, at('14T10:00:00'), at('14T10:15:00')),
        usage(CAROL, PRINTER, at('15T10:00:00'), at('15T12:00:00'), { supervisorUserId: BOB }),
        usage(BOB, LASER, at('01T10:00:00'), at('01T10:05:00')),
      );
    });

    it('counts their sessions and what they supervised, not what they received', async () => {
      const { summary, members, resources, helpers, longestSessions } = await service.getStatistics(query, [ALICE]);

      expect(summary).toMatchObject({
        sessions: 1,
        minutes: 60,
        activeMembers: 1,
        resourcesUsed: 1,
        activeDays: 1,
        longestSessionMinutes: 60,
        supervisedSessions: 1,
        previous: { sessions: 0, minutes: 0, activeMembers: 0 },
      });
      expect(members.map(({ user }) => user.id)).toEqual([ALICE]);
      expect(resources.map(({ resourceId, members: people }) => [resourceId, people])).toEqual([[LASER, 1]]);
      expect(longestSessions.map((session) => session.user.id)).toEqual([ALICE]);
      expect(helpers).toEqual([expect.objectContaining({ supervisedSessions: 1 })]);
    });

    it('names no supervisor of the person, and does not count supervised sessions as their own', async () => {
      await save(usage(CAROL, LASER, at('02T10:00:00'), at('02T11:00:00'), { supervisorUserId: BOB }));

      const { summary, helpers } = await service.getStatistics(query, [BOB]);

      expect(summary).toMatchObject({ sessions: 2, minutes: 45, supervisedSessions: 1 });
      expect(summary.previous).toEqual({ sessions: 1, minutes: 5, activeMembers: 1 });
      expect(helpers.map(({ user, supervisedSessions }) => [user.id, supervisedSessions])).toEqual([[BOB, 1]]);

      const month = { start: at('01T00:00:00'), now: at('30T00:00:00'), timeZone: 'UTC', resourceLimit: 5 };
      const { year } = await reader.findOverview({ ...month, userId: BOB });
      expect(year).toEqual({ sessions: 3, minutes: 50, activeMembers: 1 });
    });

    it('applies the selection to introductions, maintenances and newcomers too', async () => {
      const [introduction] = await source
        .getRepository(ResourceIntroduction)
        .save([{ resourceId: LASER, receiverUserId: BOB, tutorUserId: ALICE }] as ResourceIntroduction[]);
      await source.getRepository(ResourceIntroductionHistoryItem).save({
        introductionId: introduction.id,
        performedByUserId: ALICE,
        createdAt: at('12T08:00:00'),
        action: IntroductionHistoryAction.GRANT,
      });
      await source.getRepository(ResourceMaintenance).save({
        resourceId: LASER,
        startTime: at('11T00:00:00'),
        completedAt: at('12T00:00:00'),
        endTime: at('12T00:00:00'),
        completedByUser: { id: ALICE },
      });
      const helped = async (filter: object, userIds?: number[]) => {
        const { summary } = await service.getStatistics({ ...query, ...filter }, userIds);
        return [summary.introductions, summary.maintenances];
      };

      expect(await helped({ resourceIds: [LASER] }, [ALICE])).toEqual([1, 1]);
      expect(await helped({}, [BOB])).toEqual([0, 0]);
      expect(await helped({ resourceIds: [PRINTER] })).toEqual([0, 0]);
      expect(await helped({ resourceGroupId: PRINTING })).toEqual([0, 0]);
      // ALICE and CAROL are new to the workshop, only ALICE to the laser
      expect((await service.getStatistics(query)).summary.newcomers).toBe(2);
      expect((await service.getStatistics({ ...query, resourceIds: [LASER] })).summary.newcomers).toBe(1);
    });

    it('adds several people up', async () => {
      const { summary, members } = await service.getStatistics(query, [ALICE, BOB]);

      expect(summary).toMatchObject({ sessions: 3, minutes: 105, activeMembers: 2, supervisedSessions: 2 });
      expect(summary.previous).toEqual({ sessions: 1, minutes: 5, activeMembers: 1 });
      expect(members.map(({ user, minutes }) => [user.id, minutes])).toEqual([
        [ALICE, 60],
        [BOB, 45],
      ]);
    });

    it('gives nothing for an unknown person', async () => {
      const { summary, members, helpers } = await service.getStatistics(query, [99]);

      expect(summary).toMatchObject({ sessions: 0, minutes: 0, supervisedSessions: 0 });
      expect([members, helpers]).toEqual([[], []]);
    });

    it('limits everything to the chosen resources, and to those also in the group', async () => {
      const laser = await service.getStatistics({ ...query, resourceIds: [LASER] });
      expect(laser.summary).toMatchObject({ sessions: 2, minutes: 90, supervisedSessions: 1 });
      expect(laser.summary.previous.sessions).toBe(1);
      expect(laser.resources.map(({ resourceId }) => resourceId)).toEqual([LASER]);

      const both = await service.getStatistics({ ...query, resourceIds: [LASER, PRINTER] });
      expect(both.summary.sessions).toBe(4);

      const printing = { ...query, resourceGroupId: PRINTING };
      expect((await service.getStatistics({ ...printing, resourceIds: [LASER, PRINTER] })).summary.sessions).toBe(2);
      expect((await service.getStatistics({ ...printing, resourceIds: [LASER] })).summary.sessions).toBe(0);
      expect((await service.getStatistics({ ...printing, resourceGroupId: 99 })).summary.sessions).toBe(0);
      expect((await service.getStatistics({ ...query, resourceIds: [99] })).summary.sessions).toBe(0);
    });
  });

  it('uses the time zone of the caller for days, months, weekdays and hours, also across a clock change', async () => {
    // 23:30 UTC on 28 February, a Saturday, is 00:30 on Sunday 1 March in Berlin (UTC+1), and 22:30 UTC on
    // 31 March, a Tuesday, is 00:30 on Wednesday 1 April (UTC+2).
    await save(
      usage(ALICE, LASER, new Date('2026-02-28T23:30:00Z'), new Date('2026-03-01T00:30:00Z')),
      usage(ALICE, LASER, new Date('2026-03-31T22:30:00Z'), new Date('2026-03-31T23:30:00Z')),
    );
    const year = { start: new Date('2025-12-31T23:00:00Z'), end: new Date('2026-12-31T22:59:59.999Z') };

    const berlin = await service.getStatistics({ ...year, timeZone: 'Europe/Berlin' });
    expect(berlin.summary.activeDays).toBe(2);
    expect(berlin.months.filter((month) => month.sessions > 0).map(({ month }) => month)).toEqual([
      '2026-03',
      '2026-04',
    ]);
    expect(berlin.weekdayHours).toEqual([
      { weekday: 3, hour: 0, sessions: 1 },
      { weekday: 7, hour: 0, sessions: 1 },
    ]);

    const utc = await service.getStatistics({ ...year, timeZone: 'UTC' });
    expect(utc.months.filter((month) => month.sessions > 0).map(({ month }) => month)).toEqual(['2026-02', '2026-03']);
    expect(utc.weekdayHours).toEqual([
      { weekday: 2, hour: 22, sessions: 1 },
      { weekday: 6, hour: 23, sessions: 1 },
    ]);
  });

  it('reads sessions and minutes of everybody for the comparison', async () => {
    await split(ALICE, LASER, [at('12T10:00:00'), at('12T11:00:00'), at('12T12:00:00')]);
    await save(
      usage(BOB, PRINTER, at('12T10:00:00'), at('12T10:30:00')),
      usage(null, LASER, at('12T10:00:00'), at('12T11:00:00')),
    );

    expect(await reader.findUserFigures(scope)).toEqual(
      expect.arrayContaining([
        { userId: ALICE, sessions: 1, minutes: 120 },
        { userId: BOB, sessions: 1, minutes: 30 },
      ]),
    );
    expect(await reader.findUserFigures(scope)).toHaveLength(2);
  });

  it('adds up today and this year by the local calendar, with the top resources', async () => {
    await save(
      // 31 December 2025 and 1 January 2026 in Berlin
      usage(ALICE, LASER, new Date('2025-12-31T22:59:00Z'), new Date('2025-12-31T23:59:00Z')),
      usage(ALICE, LASER, new Date('2025-12-31T23:00:00Z'), new Date('2026-01-01T00:00:00Z')),
      usage(BOB, PRINTER, at('29T21:59:00'), at('29T22:19:00')),
      // already 30 September in Berlin
      usage(BOB, PRINTER, at('29T22:00:00'), at('29T22:10:00')),
      usage(CAROL, LASER, at('29T22:05:00'), null),
    );
    const options = {
      start: new Date('2025-12-31T00:00:00Z'),
      now: at('29T22:30:00'),
      timeZone: 'Europe/Berlin',
      resourceLimit: 5,
    };

    expect(await reader.findOverview(options)).toEqual({
      today: { sessions: 1, minutes: 10, activeMembers: 1 },
      year: { sessions: 3, minutes: 90, activeMembers: 2 },
      topResources: [
        { resourceId: LASER, minutes: 60 },
        { resourceId: PRINTER, minutes: 30 },
      ],
    });
    expect((await reader.findOverview({ ...options, resourceLimit: 1 })).topResources).toEqual([
      { resourceId: LASER, minutes: 60 },
    ]);
    expect(await reader.findOverview({ ...options, userId: ALICE })).toEqual({
      today: { sessions: 0, minutes: 0, activeMembers: 0 },
      year: { sessions: 1, minutes: 60, activeMembers: 1 },
      topResources: [{ resourceId: LASER, minutes: 60 }],
    });
  });

  it('counts members whose first ever session is in the range', async () => {
    await save(
      usage(ALICE, LASER, at('01T08:00:00'), at('01T09:00:00')),
      usage(ALICE, PRINTER, at('12T08:00:00'), at('12T09:00:00')),
      usage(BOB, LASER, at('12T08:00:00'), at('12T09:00:00')),
      usage(BOB, LASER, at('13T08:00:00'), at('13T09:00:00')),
      // running and pending
      usage(CAROL, LASER, at('14T08:00:00'), null),
      usage(CAROL, PRINTER, at('15T08:00:00'), at('15T09:00:00'), { isFinalized: false, lifecyclePending: true }),
    );

    expect(await reader.countNewcomers(scope)).toBe(1);
    // new to the printers, though not to the workshop
    expect(await reader.countNewcomers({ ...scope, resourceGroupId: PRINTING })).toBe(1);
    expect(await reader.countNewcomers({ ...scope, resourceIds: [PRINTER] })).toBe(1);
    expect(await reader.countNewcomers({ ...scope, resourceIds: [99] })).toBe(0);
  });

  it('counts introductions given to others, per resource and per group', async () => {
    const [laser, group, own, automatic] = await source.getRepository(ResourceIntroduction).save([
      { resourceId: LASER, receiverUserId: BOB, tutorUserId: ALICE },
      { resourceGroupId: PRINTING, receiverUserId: BOB, tutorUserId: ALICE },
      { resourceId: PRINTER, receiverUserId: ALICE, tutorUserId: ALICE },
      { resourceId: LASER, receiverUserId: CAROL, tutorUserId: BOB },
    ] as ResourceIntroduction[]);
    const history = (
      introductionId: number,
      performedByUserId: number,
      day: string,
      action: IntroductionHistoryAction,
    ) => ({ introductionId, performedByUserId, createdAt: at(day), action }) as ResourceIntroductionHistoryItem;
    await source.getRepository(ResourceIntroductionHistoryItem).save([
      history(laser.id, ALICE, '12T08:00:00', IntroductionHistoryAction.GRANT),
      history(group.id, ALICE, '12T09:00:00', IntroductionHistoryAction.GRANT),
      history(own.id, ALICE, '12T10:00:00', IntroductionHistoryAction.GRANT),
      // granted by Attraccess after sessions BOB supervised: CAROL, who received it, is stored as the performer
      history(automatic.id, CAROL, '12T11:00:00', IntroductionHistoryAction.GRANT),
      history(laser.id, CAROL, '13T08:00:00', IntroductionHistoryAction.REVOKE),
      history(laser.id, CAROL, '25T08:00:00', IntroductionHistoryAction.GRANT),
    ]);
    const given = async (filter = {}) => [...(await reader.countIntroductionsGiven({ ...scope, ...filter }))].sort();

    expect(await given()).toEqual([
      [ALICE, 2],
      [BOB, 1],
    ]);
    expect(await given({ resourceGroupId: PRINTING })).toEqual([[ALICE, 1]]);
    // the introduction to the printer group counts for the printer in it
    expect(await given({ resourceIds: [PRINTER] })).toEqual([[ALICE, 1]]);
    expect(await given({ resourceIds: [LASER] })).toEqual([
      [ALICE, 1],
      [BOB, 1],
    ]);
    expect(await given({ resourceIds: [LASER], resourceGroupId: PRINTING })).toEqual([]);
    expect(await given({ userIds: [BOB, CAROL] })).toEqual([[BOB, 1]]);
  });

  it('counts finished maintenances per person', async () => {
    const maintenance = (resourceId: number, userId: number | null, day: string | null) => ({
      resourceId,
      startTime: at('01T00:00:00'),
      completedAt: day ? at(day) : null,
      endTime: day ? at(day) : null,
      completedByUser: userId ? { id: userId } : null,
    });
    await source
      .getRepository(ResourceMaintenance)
      .save([
        maintenance(LASER, BOB, '12T08:00:00'),
        maintenance(PRINTER, BOB, '13T08:00:00'),
        maintenance(LASER, BOB, '25T08:00:00'),
        maintenance(LASER, null, null),
        maintenance(LASER, null, '14T08:00:00'),
      ]);

    expect(await reader.countMaintenancesCompleted(scope)).toEqual(
      new Map([
        [BOB, 2],
        [null, 1],
      ]),
    );
    expect(await reader.countMaintenancesCompleted({ ...scope, resourceGroupId: PRINTING })).toEqual(
      new Map([[BOB, 1]]),
    );
    expect(await reader.countMaintenancesCompleted({ ...scope, resourceIds: [LASER], userIds: [BOB] })).toEqual(
      new Map([[BOB, 1]]),
    );
  });

  it('names existing accounts only, and deleted resources too', async () => {
    await source.getRepository(User).softDelete(BOB);
    await source.getRepository(Resource).softDelete(LASER);

    expect(await reader.findActiveUsers([ALICE, BOB])).toEqual(
      new Map([[ALICE, { id: ALICE, username: 'alice', firstName: 'Alice', lastName: 'A', isDeleted: false }]]),
    );
    expect(await reader.findResourceNames([LASER, PRINTER])).toEqual(
      new Map([
        [LASER, 'Laser'],
        [PRINTER, 'Printer'],
      ]),
    );
    expect(await reader.findActiveUsers([])).toEqual(new Map());
    expect(await reader.findResourceNames([])).toEqual(new Map());
  });
});
