import { IntroductionHistoryAction, ResourceType } from '@attraccess/application-models';
import { Resource, ResourceGroup, ResourceIntroduction, User } from '@attraccess/database-entities';
import type { DataSource } from 'typeorm';
import { TypeOrmResourceIntroductionStore } from '../../database/adapters/resources/resource-introduction-store.adapter';
import { closeTestDataSource, createTestDataSource } from '../../test-utils/test-database';
import { ResourceGroupsIntroductionsService } from '../groups/introductions/resourceGroups.introductions.service';
import { ResourceIntroductionsService } from './resouceIntroductions.service';

jest.setTimeout(60_000);

/** Two first grants at once (a double click, or web and reader) share one introduction. */
describe('concurrent first introductions (persistence)', () => {
  let source: DataSource;
  let store: TypeOrmResourceIntroductionStore;
  let person: User;
  let tutors: User[];
  let resourceId: number;
  let groupId: number;

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmResourceIntroductionStore(source);
    [person, ...tutors] = await source
      .getRepository(User)
      .save(['alice', 'tutor-a', 'tutor-b'].map((username) => ({ username, email: `${username}@example.test` })));
    resourceId = (await source.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine })).id;
    groupId = (await source.getRepository(ResourceGroup).save({ name: 'Wood' })).id;
  });
  afterEach(() => closeTestDataSource(source));

  const events = { emit: jest.fn() } as never;
  const notifications = { dispatchToUser: jest.fn().mockResolvedValue(undefined) } as never;
  const retraining = { getIntroductionRetrainingStatus: jest.fn().mockResolvedValue({ isDue: false }) } as never;
  const audit = { record: jest.fn() } as never;

  /** Both callers of `method` read "no introduction yet" before either goes on to create it. */
  const readTogether = (method: 'findOfUser' | 'findOfGroupUser') => {
    const find = store[method].bind(store);
    let waiting: Array<() => void> = [];
    jest.spyOn(store, method).mockImplementation(async (...args) => {
      const found = await find(...args);
      if (waiting) {
        await new Promise<void>((resolve) => {
          waiting.push(resolve);
          if (waiting.length === 2) {
            waiting.forEach((resume) => resume());
            jest.mocked(store[method]).mockRestore();
            waiting = [];
          }
        });
      }
      return found;
    });
  };
  const introductions = () => source.getRepository(ResourceIntroduction).find({ relations: { history: true } });

  it.each(['resource', 'group'] as const)('keeps one introduction to a %s, which one withdrawal ends', async (kind) => {
    const isResource = kind === 'resource';
    const service = isResource
      ? new ResourceIntroductionsService(
          store,
          events,
          { resourceIntroductionsTotal: { inc: jest.fn() } } as never,
          notifications,
          retraining,
          audit,
        )
      : new ResourceGroupsIntroductionsService(store, events, notifications, retraining, audit);
    const ownerId = isResource ? resourceId : groupId;
    readTogether(isResource ? 'findOfUser' : 'findOfGroupUser');

    const granted = await Promise.all(
      tutors.map((tutor) => service.grant(ownerId, person.id, undefined, { tutorUserId: tutor.id })),
    );

    const [introduction, ...others] = await introductions();
    expect(others).toEqual([]);
    expect(granted.map((item) => item.introductionId)).toEqual([introduction.id, introduction.id]);
    expect(introduction.history.map((item) => item.action)).toEqual([
      IntroductionHistoryAction.GRANT,
      IntroductionHistoryAction.GRANT,
    ]);
    expect(tutors.map((tutor) => tutor.id)).toContain(introduction.tutorUserId);

    await service.revoke(ownerId, person.id);

    const valid = isResource
      ? await (service as ResourceIntroductionsService).hasValidIntroduction(ownerId, person.id)
      : await (service as ResourceGroupsIntroductionsService).hasValidIntroduction({
          groupId: ownerId,
          userId: person.id,
        });
    expect(valid).toBe(false);
    expect(await introductions()).toHaveLength(1);
  });
});
