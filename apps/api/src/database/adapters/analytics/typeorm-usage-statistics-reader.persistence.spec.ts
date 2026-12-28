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
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmUsageStatisticsReader } from './typeorm-usage-statistics-reader';

jest.setTimeout(60_000);

describe('TypeOrmUsageStatisticsReader on real PostgreSQL', () => {
  let source: DataSource;
  let reader: TypeOrmUsageStatisticsReader;
  const at = (iso: string) => new Date(`2026-09-${iso}Z`);
  const scope = { start: at('10T00:00:00'), end: at('19T23:59:59.999') };
  const LASER = 1;
  const PRINTER = 2;
  const [ALICE, BOB, CAROL] = [1, 2, 3];

  const usage = (userId: number, resourceId: number, start: Date, end: Date | null, extra = {}) =>
    ({
      userId,
      resourceId,
      usageAction: ResourceUsageAction.Usage,
      isFinalized: true,
      startTime: start,
      endTime: end,
      ...extra,
    }) as ResourceUsage;

  beforeEach(async () => {
    source = await createTestDataSource();
    reader = new TypeOrmUsageStatisticsReader(
      source.getRepository(ResourceUsage),
      source.getRepository(ResourceIntroductionHistoryItem),
      source.getRepository(ResourceMaintenance),
      source.getRepository(User),
      source.getRepository(Resource),
    );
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

  it('reads sessions that started in the scope, oldest first', async () => {
    await source.getRepository(ResourceUsage).save([
      usage(BOB, LASER, at('15T08:00:00'), at('15T09:00:00'), { supervisorUserId: ALICE }),
      usage(ALICE, PRINTER, at('10T00:00:00'), at('25T00:00:00')),
      usage(CAROL, LASER, at('16T08:00:00'), null),
      // door action, pending, before and after the scope
      usage(ALICE, LASER, at('12T08:00:00'), at('12T08:01:00'), { usageAction: ResourceUsageAction.DoorUnlock }),
      usage(ALICE, LASER, at('13T08:00:00'), at('13T09:00:00'), { isFinalized: false, lifecyclePending: true }),
      usage(ALICE, LASER, at('09T23:59:59'), at('11T00:00:00')),
      usage(ALICE, LASER, at('20T00:00:00'), at('20T01:00:00')),
    ]);

    expect(await reader.findRecords(scope)).toEqual([
      {
        id: 2,
        previousUsageId: null,
        userId: ALICE,
        resourceId: PRINTER,
        supervisorUserId: null,
        startTime: at('10T00:00:00'),
        endTime: at('25T00:00:00'),
      },
      expect.objectContaining({ id: 1, userId: BOB, supervisorUserId: ALICE }),
      expect.objectContaining({ id: 3, userId: CAROL, endTime: null }),
    ]);
    expect((await reader.findRecords({ ...scope, resourceGroupId: 1 })).map(({ id }) => id)).toEqual([2]);
    expect(await reader.findRecords({ ...scope, resourceGroupId: 99 })).toEqual([]);
    expect((await reader.findRecords({ ...scope, userId: BOB })).map(({ id }) => id)).toEqual([1]);
  });

  it('keeps the parts of a session together at both ends of the scope', async () => {
    const usages = source.getRepository(ResourceUsage);
    const split = async (start: Date, switched: Date, end: Date) => {
      const first = await usages.save(usage(ALICE, LASER, start, switched));
      const second = await usages.save(
        usage(ALICE, LASER, switched, end, { previousUsageId: first.id, sessionStartTime: start }),
      );
      return [first.id, second.id];
    };
    await split(at('09T20:00:00'), at('10T08:00:00'), at('10T20:00:00'));
    const atTheEnd = await split(at('19T20:00:00'), at('20T08:00:00'), at('20T20:00:00'));

    expect((await reader.findRecords(scope)).map(({ id }) => id)).toEqual(atTheEnd);
  });

  it('counts members whose first ever session is in the scope', async () => {
    await source
      .getRepository(ResourceUsage)
      .save([
        usage(ALICE, LASER, at('01T08:00:00'), at('01T09:00:00')),
        usage(ALICE, PRINTER, at('12T08:00:00'), at('12T09:00:00')),
        usage(BOB, LASER, at('12T08:00:00'), at('12T09:00:00')),
        usage(BOB, LASER, at('13T08:00:00'), at('13T09:00:00')),
      ]);

    expect(await reader.countNewcomers(scope)).toBe(1);
    // new to the printers, though not to the workshop
    expect(await reader.countNewcomers({ ...scope, resourceGroupId: 1 })).toBe(1);
  });

  it('counts introductions given to others, per machine and per group', async () => {
    const [laser, group, own, automatic] = await source.getRepository(ResourceIntroduction).save([
      { resourceId: LASER, receiverUserId: BOB, tutorUserId: ALICE },
      { resourceGroupId: 1, receiverUserId: BOB, tutorUserId: ALICE },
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

    expect(await reader.countIntroductionsGiven(scope)).toEqual(
      new Map([
        [ALICE, 2],
        [BOB, 1],
      ]),
    );
    expect(await reader.countIntroductionsGiven({ ...scope, resourceGroupId: 1 })).toEqual(new Map([[ALICE, 1]]));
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
    expect(await reader.countMaintenancesCompleted({ ...scope, resourceGroupId: 1 })).toEqual(new Map([[BOB, 1]]));
  });

  it('names existing accounts only, and deleted machines too', async () => {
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
