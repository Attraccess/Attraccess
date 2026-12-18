import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import type { DataSource } from 'typeorm';
import {
  Resource,
  ResourceGroup,
  ResourceIntroducer,
  ResourceMaintenance,
  ResourceMaintenanceRequest,
  User,
} from '@attraccess/database-entities';
import {
  MaintenanceRequestStatus,
  ResourceIntroducerType,
  ResourceMaintenanceScheduleDurationBasis,
  ResourceMaintenanceScheduleTriggerType,
  ResourceType,
  UsageDurationUnit,
} from '@attraccess/application-models';
import { TypeOrmResourceMaintenanceStore } from './maintenance-store.adapter';
import {
  TypeOrmMaintenanceNotificationStore,
  TypeOrmMaintenanceRequestStore,
} from './maintenance-request-store.adapter';
import { TypeOrmMaintenanceScheduleStore } from './maintenance-schedule-store.adapter';
import { TypeOrmResourceRecipientStore } from './resource-recipient-store.adapter';
import { legacyEngineTransactionScope } from '../common/legacy-engine-transaction';

describe('maintenance stores on real PostgreSQL', () => {
  let source: DataSource;
  let maintenance: TypeOrmResourceMaintenanceStore;
  let requests: TypeOrmMaintenanceRequestStore;
  let notifications: TypeOrmMaintenanceNotificationStore;
  let schedules: TypeOrmMaintenanceScheduleStore;
  let audit: { record: jest.Mock };
  let resourceId: number;
  let userId: number;

  const newUser = (username: string) =>
    source.getRepository(User).save(source.getRepository(User).create({ username, email: `${username}@example.test` }));

  beforeEach(async () => {
    source = await createTestDataSource();
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    maintenance = new TypeOrmResourceMaintenanceStore(source);
    requests = new TypeOrmMaintenanceRequestStore(source);
    notifications = new TypeOrmMaintenanceNotificationStore(source, new TypeOrmResourceRecipientStore(source));
    schedules = new TypeOrmMaintenanceScheduleStore(source, audit as never);
    resourceId = (
      await source
        .getRepository(Resource)
        .save(source.getRepository(Resource).create({ name: 'Laser', type: ResourceType.Machine }))
    ).id;
    userId = (await newUser('alice')).id;
  });

  afterEach(async () => {
    await closeTestDataSource(source);
  });

  describe('maintenance records', () => {
    it('stores a manual maintenance and returns the audit user without secrets or the e-mail address', async () => {
      const created = await maintenance.createManual({
        resourceId,
        startTime: new Date('2030-01-01T10:00:00Z'),
        endTime: null,
        reason: 'Belt',
        createdByUserId: userId,
      });

      expect(created).toMatchObject({ resourceId, reason: 'Belt', endTime: null, completedAt: null });
      expect(created.createdByUser).toMatchObject({ id: userId, username: 'alice', isDeleted: false });
      expect(JSON.stringify(created)).not.toContain('example.test');
      // Only the user summary (ATT-1449).
      expect(Object.keys(created.createdByUser ?? {}).sort()).toEqual(
        ['firstName', 'id', 'isDeleted', 'lastName', 'username'].sort(),
      );
    });

    it('filters upcoming, active and past maintenances by completedAt, not endTime, and pages them soonest first', async () => {
      const now = new Date('2030-06-01T00:00:00Z');
      const make = (startTime: string, endTime: string | null) =>
        maintenance.createManual({
          resourceId,
          startTime: new Date(startTime),
          endTime: endTime ? new Date(endTime) : null,
          reason: startTime,
        });
      await make('2030-07-01T00:00:00Z', '2030-07-02T00:00:00Z'); // upcoming
      await make('2030-06-01T00:00:00Z', null); // starts exactly now: active
      await make('2030-05-01T00:00:00Z', null); // active, open-ended
      await make('2030-05-15T00:00:00Z', '2030-08-01T00:00:00Z'); // active, expected end ahead
      await make('2030-04-01T00:00:00Z', '2030-04-02T00:00:00Z'); // active, expected end passed (overdue)
      const done = await make('2030-03-01T00:00:00Z', '2030-09-01T00:00:00Z');
      await maintenance.markFinished(done.id, new Date('2030-03-02T00:00:00Z')); // past, finished early

      const page = (flags: Partial<{ includeUpcoming: boolean; includeActive: boolean; includePast: boolean }>) =>
        maintenance.page(resourceId, {
          includeUpcoming: false,
          includeActive: false,
          includePast: false,
          ...flags,
          now,
          skip: 0,
          take: 10,
        });
      const reasons = async (flags: Parameters<typeof page>[0]) => (await page(flags)).data.map((m) => m.reason);

      expect(await reasons({ includeUpcoming: true })).toEqual(['2030-07-01T00:00:00Z']);
      expect(await reasons({ includeActive: true })).toEqual([
        '2030-04-01T00:00:00Z',
        '2030-05-01T00:00:00Z',
        '2030-05-15T00:00:00Z',
        '2030-06-01T00:00:00Z',
      ]);
      expect(await reasons({ includePast: true })).toEqual(['2030-03-01T00:00:00Z']);
      // Each row falls into exactly one class: the three filters partition the list.
      expect((await page({ includeUpcoming: true, includeActive: true })).total).toBe(5);
      expect((await page({ includeActive: true, includePast: true })).total).toBe(5);
      const all = await page({ includeUpcoming: true, includeActive: true, includePast: true });
      expect(all.total).toBe(6);
      expect(all.data.map((m) => m.reason)).toEqual([
        '2030-03-01T00:00:00Z',
        '2030-04-01T00:00:00Z',
        '2030-05-01T00:00:00Z',
        '2030-05-15T00:00:00Z',
        '2030-06-01T00:00:00Z',
        '2030-07-01T00:00:00Z',
      ]);
      expect(
        (
          await maintenance.page(resourceId, {
            includeUpcoming: true,
            includeActive: true,
            includePast: true,
            now,
            skip: 2,
            take: 1,
          })
        ).data,
      ).toHaveLength(1);
    });

    it('sorts by a whitelisted field, empty end times last in both directions', async () => {
      const make = (startTime: string, endTime: string | null, reason: string) =>
        maintenance.createManual({
          resourceId,
          startTime: new Date(startTime),
          endTime: endTime ? new Date(endTime) : null,
          reason,
        });
      await make('2030-07-01T00:00:00Z', null, 'Laser tube 50%');
      await make('2030-05-01T00:00:00Z', '2030-05-03T00:00:00Z', 'laser lens');
      await make('2030-04-01T00:00:00Z', '2030-05-02T00:00:00Z', 'Belt');
      const reasons = async (extra: Partial<Parameters<typeof maintenance.page>[1]>) =>
        (
          await maintenance.page(resourceId, {
            includeUpcoming: true,
            includeActive: true,
            includePast: true,
            now: new Date('2030-06-01T00:00:00Z'),
            skip: 0,
            take: 10,
            ...extra,
          })
        ).data.map((m) => m.reason);

      expect(await reasons({})).toEqual(['Belt', 'laser lens', 'Laser tube 50%']);
      expect(await reasons({ sort: { sortBy: 'startTime', sortDirection: 'desc' } })).toEqual([
        'Laser tube 50%',
        'laser lens',
        'Belt',
      ]);
      expect(await reasons({ sort: { sortBy: 'endTime', sortDirection: 'desc' } })).toEqual([
        'laser lens',
        'Belt',
        'Laser tube 50%',
      ]);
      expect(await reasons({ sort: { sortBy: 'endTime' } })).toEqual(['Belt', 'laser lens', 'Laser tube 50%']);
    });

    it('finishes a maintenance with the completing user and reports active maintenance', async () => {
      const created = await maintenance.createManual({
        resourceId,
        startTime: new Date('2020-01-01T00:00:00Z'),
        endTime: null,
        reason: null,
      });
      expect(await maintenance.hasActive({ resourceId }, new Date())).toBe(true);
      expect(await maintenance.activeResourceIds([resourceId, 999], new Date())).toEqual(new Set([resourceId]));

      const finished = await maintenance.markFinished(created.id, new Date('2021-01-01T00:00:00Z'), userId);

      expect(finished?.endTime).toEqual(new Date('2021-01-01T00:00:00Z'));
      expect(finished?.completedAt).toEqual(new Date('2021-01-01T00:00:00Z'));
      expect(finished?.completedByUser?.username).toBe('alice');
      expect(await maintenance.hasActive({ resourceId }, new Date())).toBe(false);
      expect(await maintenance.activeResourceIds([resourceId], new Date())).toEqual(new Set());
    });

    it('finishes a maintenance only once: a second finish matches no row and changes nothing', async () => {
      const created = await maintenance.createManual({
        resourceId,
        startTime: new Date('2020-01-01T00:00:00Z'),
        endTime: new Date('2020-02-01T00:00:00Z'),
        reason: null,
      });
      const bob = await newUser('bob');
      await maintenance.markFinished(created.id, new Date('2021-01-01T00:00:00Z'), userId);

      expect(await maintenance.markFinished(created.id, new Date('2022-01-01T00:00:00Z'), bob.id)).toBeNull();

      const stored = await maintenance.findById(created.id);
      expect(stored?.completedAt).toEqual(new Date('2021-01-01T00:00:00Z'));
      expect(stored?.endTime).toEqual(new Date('2021-01-01T00:00:00Z'));
      expect(stored?.completedByUser?.username).toBe('alice');
    });

    it('does not finish a maintenance that starts after the finish time or does not exist', async () => {
      const created = await maintenance.createManual({
        resourceId,
        startTime: new Date('2030-01-01T00:00:00Z'),
        endTime: null,
        reason: null,
      });

      expect(await maintenance.markFinished(created.id, new Date('2029-12-31T23:59:59Z'), userId)).toBeNull();
      expect(await maintenance.markFinished(999_999, new Date('2030-01-02T00:00:00Z'))).toBeNull();
      expect((await maintenance.findById(created.id))?.completedAt).toBeNull();
    });

    it('lists the distinct resources with an unfinished maintenance started in (after, until]', async () => {
      const after = new Date('2030-06-01T00:00:00Z');
      const until = new Date('2030-06-01T01:00:00Z');
      const newResource = async (name: string) =>
        (
          await source
            .getRepository(Resource)
            .save(source.getRepository(Resource).create({ name, type: ResourceType.Machine }))
        ).id;
      const make = async (forResource: number, startTime: Date, finish = false) => {
        const created = await maintenance.createManual({
          resourceId: forResource,
          startTime,
          endTime: null,
          reason: null,
        });
        if (finish) await maintenance.markFinished(created.id, new Date(startTime.getTime() + 1000));
      };
      const atAfter = await newResource('at after');
      const justAfter = await newResource('just after');
      const atUntil = await newResource('at until');
      const pastUntil = await newResource('past until');
      const finished = await newResource('finished');
      await make(atAfter, after); // excluded: the lower bound is exclusive
      await make(justAfter, new Date(after.getTime() + 1000));
      await make(atUntil, until);
      await make(pastUntil, new Date(until.getTime() + 1000)); // excluded
      await make(finished, new Date(after.getTime() + 60_000), true); // excluded: already finished
      // Two on one resource: listed once.
      await make(resourceId, new Date(after.getTime() + 5000));
      await make(resourceId, new Date(after.getTime() + 10_000));

      expect(await maintenance.resourceIdsStartedBetween(after, until)).toEqual(
        [resourceId, justAfter, atUntil].sort((a, b) => a - b),
      );
    });

    it.each([
      ['an expected end in the future', '2099-01-01T00:00:00Z'],
      ['an expected end that has passed', '2020-01-02T00:00:00Z'],
    ])('treats a started, unfinished maintenance with %s as active', async (_label, endTime) => {
      await maintenance.createManual({
        resourceId,
        startTime: new Date('2020-01-01T00:00:00Z'),
        endTime: new Date(endTime),
        reason: null,
      });

      expect(await maintenance.hasActive({ resourceId }, new Date())).toBe(true);
      expect(await maintenance.activeResourceIds([resourceId], new Date())).toEqual(new Set([resourceId]));
    });

    it('gives the active maintenances, earliest first: no planned, finished or foreign ones', async () => {
      const other = await source.getRepository(Resource).save({ name: 'Saw', type: ResourceType.Machine });
      const add = (reason: string, startTime: string, onResource = resourceId) =>
        maintenance.createManual({
          resourceId: onResource,
          startTime: new Date(startTime),
          endTime: null,
          reason,
          createdByUserId: userId,
        });
      await add('late', '2030-01-02T10:00:00Z');
      await add('early', '2030-01-01T10:00:00Z');
      await add('planned', '2030-02-01T10:00:00Z');
      await add('foreign', '2030-01-01T10:00:00Z', other.id);
      const done = await add('done', '2030-01-01T09:00:00Z');
      await source
        .getRepository(ResourceMaintenance)
        .update({ id: done.id }, { completedAt: new Date('2030-01-01T11:00:00Z') });

      const active = await maintenance.activeOf([resourceId], new Date('2030-01-03T00:00:00Z'));
      expect(active.map((entry) => entry.reason)).toEqual(['early', 'late']);
      expect(active[0].createdByUser).toMatchObject({ id: userId });
      expect(await maintenance.activeOf([], new Date())).toEqual([]);
    });

    it('does not treat an upcoming maintenance as active', async () => {
      await maintenance.createManual({
        resourceId,
        startTime: new Date('2099-01-01T00:00:00Z'),
        endTime: null,
        reason: null,
      });

      expect(await maintenance.hasActive({ resourceId }, new Date())).toBe(false);
      expect(await maintenance.activeResourceIds([resourceId], new Date())).toEqual(new Set());
    });

    it('overlaps by the window end: actual end once finished, a future estimate, else open-ended', async () => {
      const now = new Date('2030-06-01T00:00:00Z');
      const make = async (reason: string, startTime: string, endTime: string | null, completedAt?: string) => {
        const created = await maintenance.createManual({
          resourceId,
          startTime: new Date(startTime),
          endTime: endTime ? new Date(endTime) : null,
          reason,
        });
        if (completedAt) await maintenance.markFinished(created.id, new Date(completedAt));
      };
      await make('finished', '2030-05-01T00:00:00Z', '2030-09-01T00:00:00Z', '2030-05-02T00:00:00Z');
      await make('estimate-ahead', '2030-05-03T00:00:00Z', '2030-06-10T00:00:00Z');
      await make('overdue', '2030-05-04T00:00:00Z', '2030-05-05T00:00:00Z');
      // An estimate of exactly now has passed too, as in maintenanceWindowEnd.
      await make('estimate-now', '2030-05-05T12:00:00Z', '2030-06-01T00:00:00Z');
      await make('open', '2030-05-06T00:00:00Z', null);
      await make('later', '2030-07-01T00:00:00Z', '2030-07-02T00:00:00Z');

      const overlapping = async (from: string, to: string) =>
        (await maintenance.findOverlapping(resourceId, new Date(from), new Date(to), now)).map((m) => m.reason);

      // [start, completedAt): the finished one no longer reaches the original estimate.
      expect(await overlapping('2030-05-01T12:00:00Z', '2030-05-01T13:00:00Z')).toEqual(['finished']);
      expect(await overlapping('2030-05-02T00:00:00Z', '2030-05-02T01:00:00Z')).toEqual([]);
      // Now: everything started and unfinished, whatever its estimate says.
      expect(await overlapping('2030-06-01T00:00:00Z', '2030-06-01T00:00:01Z')).toEqual([
        'estimate-ahead',
        'overdue',
        'estimate-now',
        'open',
      ]);
      // After the future estimate only the overdue and open-ended ones remain.
      expect(await overlapping('2030-06-10T00:00:00Z', '2030-06-11T00:00:00Z')).toEqual([
        'overdue',
        'estimate-now',
        'open',
      ]);
      expect(await overlapping('2030-07-01T12:00:00Z', '2030-07-01T13:00:00Z')).toEqual([
        'overdue',
        'estimate-now',
        'open',
        'later',
      ]);
    });

    it('does not report a maintenance that starts in the future as active', async () => {
      await maintenance.createManual({
        resourceId,
        startTime: new Date('2099-01-01T00:00:00Z'),
        endTime: null,
        reason: null,
      });

      expect(await maintenance.hasActive({ resourceId }, new Date())).toBe(false);
      expect(await maintenance.activeResourceIds([resourceId], new Date())).toEqual(new Set());
    });

    it('creates scheduled maintenance inside the caller transaction and returns null for a missing resource', async () => {
      const scheduleId = await schedules.create({
        resourceId,
        name: null,
        triggerType: ResourceMaintenanceScheduleTriggerType.TIME_INTERVAL,
        durationBasis: ResourceMaintenanceScheduleDurationBasis.SESSION_DURATION,
        enabled: true,
        configs: { timeIntervalConfig: { duration: 1, unit: UsageDurationUnit.DAYS } },
      });
      const rolledBack = source.transaction(async (manager) => {
        const created = await maintenance.createFromSchedule(
          { resourceId, scheduleId, reason: 'Due', startTime: new Date() },
          legacyEngineTransactionScope(manager),
        );
        expect(created?.reason).toBe('Due');
        expect(await maintenance.hasActive({ resourceId }, new Date(), legacyEngineTransactionScope(manager))).toBe(
          true,
        );
        throw new Error('roll back');
      });
      await expect(rolledBack).rejects.toThrow('roll back');
      expect(await maintenance.hasActive({ resourceId }, new Date())).toBe(false);
      expect(
        await maintenance.createFromSchedule({ resourceId: 999, scheduleId: 1, reason: 'x', startTime: new Date() }),
      ).toBeNull();
    });
  });

  describe('maintenance access', () => {
    it('finds direct and group introducer grants and tells a missing resource apart', async () => {
      const group = await source
        .getRepository(ResourceGroup)
        .save(source.getRepository(ResourceGroup).create({ name: 'Wood' }));
      const resource = await source
        .getRepository(Resource)
        .findOneOrFail({ where: { id: resourceId }, relations: { groups: true } });
      resource.groups = [group];
      await source.getRepository(Resource).save(resource);
      const direct = await newUser('direct');
      const viaGroup = await newUser('group');
      const stranger = await newUser('stranger');
      const introducers = source.getRepository(ResourceIntroducer);
      await introducers.save(
        introducers.create({ resourceId, userId: direct.id, type: ResourceIntroducerType.MAINTAINER }),
      );
      await introducers.save(
        introducers.create({ resourceGroupId: group.id, userId: viaGroup.id, type: ResourceIntroducerType.INTRODUCER }),
      );

      expect(await maintenance.lookupMaintenanceAccess(direct.id, resourceId)).toBe('direct');
      expect(await maintenance.lookupMaintenanceAccess(viaGroup.id, resourceId)).toBe('group');
      expect(await maintenance.lookupMaintenanceAccess(stranger.id, resourceId)).toBe('none');
      expect(await maintenance.lookupMaintenanceAccess(direct.id, 999)).toBe('resource-missing');
      expect(await maintenance.introducerManagedResourceIds(viaGroup.id, [resourceId, 999])).toEqual(
        new Set([resourceId]),
      );
      expect(await maintenance.introducerManagedResourceIds(stranger.id, [resourceId])).toEqual(new Set());
    });
  });

  describe('maintenance requests', () => {
    it('counts the open requests of a resource and gives the time of the newest', async () => {
      const repository = source.getRepository(ResourceMaintenanceRequest);
      const add = async (createdAt: string, status = MaintenanceRequestStatus.OPEN) => {
        const { id } = await requests.create(resourceId, userId, 'Noise');
        await repository.update({ id }, { createdAt: new Date(createdAt), status });
      };
      await add('2030-01-02T10:00:00Z');
      await add('2030-01-01T10:00:00Z');
      await add('2030-01-03T10:00:00Z', MaintenanceRequestStatus.DISMISSED);
      expect(await requests.openOf([resourceId, 999])).toEqual(
        new Map([[resourceId, { count: 2, newestAt: new Date('2030-01-02T10:00:00Z') }]]),
      );
    });

    it('creates, pages and resolves a request with a resulting maintenance', async () => {
      const created = await requests.create(resourceId, userId, 'Grinding noise');
      expect(created).toMatchObject({ resourceId, reason: 'Grinding noise', status: MaintenanceRequestStatus.OPEN });
      expect(created.createdByUser?.username).toBe('alice');

      expect((await requests.page(resourceId, MaintenanceRequestStatus.OPEN, 0, 10)).total).toBe(1);

      const made = await maintenance.createManual({ resourceId, startTime: new Date(), endTime: null, reason: 'Fix' });
      const resolved = await requests.resolve(created.id, {
        status: MaintenanceRequestStatus.RESOLVED,
        resolvedByUserId: userId,
        resolvedAt: new Date('2030-01-01T00:00:00Z'),
        resultingMaintenanceId: made.id,
      });

      expect(resolved.status).toBe(MaintenanceRequestStatus.RESOLVED);
      expect(resolved.resolvedByUser?.username).toBe('alice');
      expect(resolved.resultingMaintenance?.id).toBe(made.id);
      expect((await requests.page(resourceId, MaintenanceRequestStatus.OPEN, 0, 10)).total).toBe(0);
      expect(await requests.findById(created.id)).toMatchObject({ status: MaintenanceRequestStatus.RESOLVED });
      expect(await requests.findById(999)).toBeNull();
      expect(await source.getRepository(ResourceMaintenanceRequest).count()).toBe(1);
    });
  });

  describe('notification lookups', () => {
    it('reads the request creator, the resource groups and the introducer users', async () => {
      const group = await source
        .getRepository(ResourceGroup)
        .save(source.getRepository(ResourceGroup).create({ name: 'Wood' }));
      const resource = await source
        .getRepository(Resource)
        .findOneOrFail({ where: { id: resourceId }, relations: { groups: true } });
      resource.groups = [group];
      await source.getRepository(Resource).save(resource);
      const introducer = await newUser('intro');
      const introducers = source.getRepository(ResourceIntroducer);
      await introducers.save(
        introducers.create({
          resourceGroupId: group.id,
          userId: introducer.id,
          type: ResourceIntroducerType.INTRODUCER,
        }),
      );
      const request = await requests.create(resourceId, userId, 'Noise');

      expect(await notifications.findRequest(request.id)).toEqual({
        id: request.id,
        reason: 'Noise',
        createdByUsername: 'alice',
        createdByDisplayName: 'alice',
      });
      expect(await notifications.findResource(resourceId)).toEqual({
        id: resourceId,
        name: 'Laser',
        groupIds: [group.id],
      });
      expect(await notifications.findResource(999)).toBeNull();
      expect(await notifications.findIntroducerUsers(resourceId, [group.id])).toEqual([
        {
          id: introducer.id,
          username: 'intro',
          firstName: null,
          lastName: null,
          email: 'intro@example.test',
          locale: 'en',
          dateTimeLocale: null,
        },
      ]);
      expect(await notifications.findIntroducerUsers(resourceId, [])).toEqual([]);
      expect((await notifications.findUsersByIds([userId, introducer.id])).map((user) => user.id).sort()).toEqual(
        [userId, introducer.id].sort(),
      );
    });

    it('reads the health notification grace period of the resource', async () => {
      await source.getRepository(Resource).update(resourceId, { healthNotificationGracePeriodSeconds: 300 });

      expect(await new TypeOrmResourceRecipientStore(source).findResource(resourceId)).toEqual(
        expect.objectContaining({ id: resourceId, name: 'Laser', healthNotificationGracePeriodSeconds: 300 }),
      );
    });
  });

  describe('maintenance schedules', () => {
    const intervalSchedule = (id: number) => ({
      resourceId: id,
      name: 'Weekly',
      triggerType: ResourceMaintenanceScheduleTriggerType.TIME_INTERVAL,
      durationBasis: ResourceMaintenanceScheduleDurationBasis.SESSION_DURATION,
      enabled: true,
      configs: { timeIntervalConfig: { duration: 7, unit: UsageDurationUnit.DAYS } },
    });

    it('stores a schedule with its matching config only and reads it back', async () => {
      const id = await schedules.create({
        ...intervalSchedule(resourceId),
        configs: {
          timeIntervalConfig: { duration: 7, unit: UsageDurationUnit.DAYS },
          usageCountConfig: { thresholdSessions: 5 },
        },
      });
      const found = await schedules.findOne(resourceId, id);

      expect(found).toMatchObject({ id, name: 'Weekly', enabled: true });
      expect(found?.timeIntervalConfig).toMatchObject({ duration: 7, unit: UsageDurationUnit.DAYS });
      expect(found?.usageCountConfig).toBeNull();
      expect(await schedules.findOne(999, id)).toBeNull();
      expect(await schedules.findResourceType(resourceId)).toEqual({ type: ResourceType.Machine });
      expect((await schedules.listForResource(resourceId)).map((schedule) => schedule.id)).toEqual([id]);
    });

    it('rolls the schedule back when its config cannot be stored', async () => {
      await expect(
        schedules.create({
          ...intervalSchedule(resourceId),
          configs: { timeIntervalConfig: { duration: 7, unit: undefined as never } },
        }),
      ).rejects.toThrow();
      expect(await schedules.listForResource(resourceId)).toEqual([]);
    });

    it('replaces the trigger configs together with the patch', async () => {
      const id = await schedules.create(intervalSchedule(resourceId));

      await schedules.update(
        id,
        { name: null, triggerType: ResourceMaintenanceScheduleTriggerType.USAGE_COUNT, enabled: false },
        {
          triggerType: ResourceMaintenanceScheduleTriggerType.USAGE_COUNT,
          configs: {
            timeIntervalConfig: { duration: 7, unit: UsageDurationUnit.DAYS },
            usageCountConfig: { thresholdSessions: 9 },
          },
        },
      );

      const found = await schedules.findOne(resourceId, id);
      expect(found).toMatchObject({
        name: null,
        enabled: false,
        triggerType: ResourceMaintenanceScheduleTriggerType.USAGE_COUNT,
      });
      expect(found?.usageCountConfig).toMatchObject({ thresholdSessions: 9 });
      expect(found?.timeIntervalConfig).toBeNull();
    });

    it('deletes the schedule, its configs and the maintenance link together with the audit event', async () => {
      const id = await schedules.create(intervalSchedule(resourceId));
      await maintenance.createFromSchedule({ resourceId, scheduleId: id, reason: 'Due', startTime: new Date() });
      const event = { domain: 'resource', action: 'maintenance_schedule.deleted' } as never;

      await schedules.deleteWithAudit(id, event);

      expect(await schedules.findOne(resourceId, id)).toBeNull();
      expect(await source.getRepository(ResourceMaintenance).count()).toBe(1);
      expect(audit.record).toHaveBeenCalledWith(event, expect.anything());
    });

    it('keeps the schedule when the audit row cannot be written', async () => {
      const id = await schedules.create(intervalSchedule(resourceId));
      audit.record.mockRejectedValue(new Error('audit unavailable'));

      await expect(schedules.deleteWithAudit(id, {} as never)).rejects.toThrow('audit unavailable');

      expect(await schedules.findOne(resourceId, id)).not.toBeNull();
    });
  });
});
