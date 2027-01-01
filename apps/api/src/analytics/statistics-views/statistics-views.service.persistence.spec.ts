import { ConflictException, ForbiddenException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { DashboardPin, StatisticsSavedView, User } from '@attraccess/database-entities';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource } from 'typeorm';
import { PostgresDatabaseFixture } from '../../database/adapters/postgres-database.test-fixture';
import { TypeOrmStatisticsViewStore } from '../../database/adapters/analytics/typeorm-statistics-view.store';
import { unitOfWorkFor } from '../../database/adapters/shared-unit-of-work';
import { CreateStatisticsViewDto, type StatisticsViewFiltersDto } from './dtos/statisticsView.dto';
import { MAX_STATISTICS_VIEWS, StatisticsViewsService } from './statistics-views.service';

jest.setTimeout(60_000);

const filters = (changes: Partial<StatisticsViewFiltersDto> = {}): StatisticsViewFiltersDto => ({
  period: 'lastMonth',
  userIds: [],
  resourceIds: [],
  ...changes,
});

describe('StatisticsViewsService on real PostgreSQL', () => {
  let fixture: PostgresDatabaseFixture;
  let source: DataSource;
  let service: StatisticsViewsService;
  let userId: number;
  let otherUserId: number;

  const save = (name: string, more: Partial<CreateStatisticsViewDto> = {}, owner = userId) =>
    service.create(owner, { name, filters: filters(), ...more }, true);
  const names = async (owner = userId) => (await service.list(owner)).map(({ name }) => name);

  beforeEach(async () => {
    fixture = await PostgresDatabaseFixture.create();
    source = await fixture.open();
    const users = source.getRepository(User);
    userId = (await users.save({ username: 'saver', email: 'saver@example.com' } as User)).id;
    otherUserId = (await users.save({ username: 'other', email: 'other@example.com' } as User)).id;
    const uow = unitOfWorkFor(source);
    service = new StatisticsViewsService(new TypeOrmStatisticsViewStore(source, uow), uow);
  });

  afterEach(() => fixture.close());

  it('stores every filter and lists only the own views, by name', async () => {
    const custom = filters({
      period: 'custom',
      start: '2026-03-01',
      end: '2026-03-31',
      userIds: [3, 1],
      resourceIds: [7],
      groupId: 2,
      maxSessionHours: 48,
    });
    await service.create(userId, { name: 'b', filters: custom }, true);
    await save('A');
    await save('Theirs', {}, otherUserId);

    const views = await service.list(userId);
    expect(views.map(({ name }) => name)).toEqual(['A', 'b']);
    expect(views[1].filters).toEqual(custom);
    expect(views[0].filters).toMatchObject({ period: 'lastMonth', start: null, end: null, groupId: null });
  });

  it('refuses a taken name ignoring case, also when both arrive at once, but not for somebody else', async () => {
    await save('Laser');
    await expect(save('laser')).rejects.toBeInstanceOf(ConflictException);
    await expect(save('LASER', {}, otherUserId)).resolves.toMatchObject({ name: 'LASER' });

    const results = await Promise.allSettled([save('Mill'), save('mill')]);
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('holds at most 50 views, also when several arrive at once', async () => {
    for (let index = 0; index < MAX_STATISTICS_VIEWS - 1; index++) await save(`View ${index}`);
    const results = await Promise.allSettled([save('One'), save('Two'), save('Three')]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    await expect(save('Four')).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(await service.list(userId)).toHaveLength(MAX_STATISTICS_VIEWS);
  });

  it('keeps at most one start view, enforced by the database too', async () => {
    const first = await save('First', { isStartView: true });
    await save('Second', { isStartView: true });
    const starts = async () => (await service.list(userId)).filter((view) => view.isStartView).map(({ name }) => name);
    expect(await starts()).toEqual(['Second']);

    await service.update(userId, first.id, { isStartView: true }, false);
    expect(await starts()).toEqual(['First']);
    await service.update(userId, first.id, { isStartView: false }, false);
    expect(await starts()).toEqual([]);

    await service.update(userId, first.id, { isStartView: true }, false);
    await expect(
      source.getRepository(StatisticsSavedView).update({ userId, name: 'Second' }, { isStartView: true }),
    ).rejects.toThrow('IDX_statistics_saved_view_user_start');
  });

  it('answers 404 for the view of somebody else, as for a missing one, and leaves it alone', async () => {
    const theirs = await save('Theirs', {}, otherUserId);
    for (const id of [theirs.id, theirs.id + 100, 3_000_000_000]) {
      await expect(service.update(userId, id, { name: 'Mine now' }, true)).rejects.toThrow(
        new NotFoundException(`Saved view ${id} does not exist`),
      );
      await expect(service.delete(userId, id)).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(await names(otherUserId)).toEqual(['Theirs']);
  });

  it('lets people be chosen only with the permission, and keeps them otherwise', async () => {
    const withPeople = filters({ userIds: [1, 2] });
    await expect(service.create(userId, { name: 'x', filters: withPeople }, false)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const view = await service.create(userId, { name: 'x', filters: withPeople }, true);

    // Renaming, start view and other filters keep working.
    await expect(service.update(userId, view.id, { name: 'y', isStartView: true }, false)).resolves.toMatchObject({
      name: 'y',
      filters: { userIds: [1, 2] },
    });
    await service.update(userId, view.id, { filters: filters({ userIds: [2, 1], resourceIds: [5] }) }, false);
    for (const userIds of [[], [1], [1, 3]]) {
      await expect(service.update(userId, view.id, { filters: filters({ userIds }) }, false)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    }
  });

  it('removes the dashboard tile with the view', async () => {
    const view = await save('Pinned');
    await source
      .getRepository(DashboardPin)
      .save({ userId, itemType: 'statistics-view', itemId: String(view.id), position: 0 });

    await service.delete(userId, view.id);

    expect(await service.list(userId)).toEqual([]);
    expect(await source.getRepository(DashboardPin).countBy({ userId })).toBe(0);
  });
});

describe('CreateStatisticsViewDto', () => {
  const errorsOf = async (body: object) =>
    JSON.stringify(await validate(plainToInstance(CreateStatisticsViewDto, body)));
  const valid = { name: 'x', filters: filters() };

  it('trims the name and takes 1 to 100 characters', async () => {
    expect(plainToInstance(CreateStatisticsViewDto, { ...valid, name: '  x  ' }).name).toBe('x');
    expect(await errorsOf({ ...valid, name: 'a'.repeat(100) })).toBe('[]');
    for (const name of ['', '   ', 'a'.repeat(101), 5]) {
      expect(await errorsOf({ ...valid, name })).toContain('"property":"name"');
    }
  });

  it('takes a custom range only as two real days in order, at most 10 years apart', async () => {
    const custom = (start: unknown, end: unknown) =>
      errorsOf({ ...valid, filters: { ...filters(), period: 'custom', start, end } });
    expect(await custom('2026-01-01', '2026-01-01')).toBe('[]');
    for (const [start, end] of [
      ['2026-02-30', '2026-03-01'],
      ['2026-03-02', '2026-03-01'],
      ['2010-01-01', '2026-01-01'],
      ['1969-12-31', '1970-01-02'],
      ['2026-01-01', null],
      [undefined, '2026-01-01'],
      ['2026-01-01T00:00:00Z', '2026-01-02'],
    ]) {
      expect(await custom(start, end)).not.toBe('[]');
    }
  });

  it('refuses unknown periods and more than 100, repeated or impossible ids', async () => {
    for (const change of [
      { period: 'forever' },
      { userIds: Array.from({ length: 101 }, (_, index) => index + 1) },
      { userIds: [1, 1] },
      { resourceIds: [0] },
      { resourceIds: ['7'] },
      { resourceIds: undefined },
      { groupId: -1 },
      { maxSessionHours: 1.5 },
    ]) {
      expect(await errorsOf({ ...valid, filters: { ...filters(), ...change } })).not.toBe('[]');
    }
  });

  it('requires the filters', async () => {
    expect(await errorsOf({ name: 'x' })).toContain('"property":"filters"');
  });
});
