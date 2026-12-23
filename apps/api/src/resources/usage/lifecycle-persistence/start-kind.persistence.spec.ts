import { ResourceFlowNodeType, ResourceFormAction } from '@attraccess/application-models';
import { Form, FormSubmission, Resource, ResourceUsage } from '@attraccess/database-entities';
import { TypeOrmResourceFormStore } from '../../../database/adapters/resources/resource-form-store.adapter';
import { unitOfWorkFor } from '../../../database/adapters/shared-unit-of-work';
import {
  closeLifecycleFixture,
  resetTestFixture,
} from '../../../database/adapters/usage/lifecycle-fixtures/setup.test-fixture';
import { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from '../../../database/adapters/usage/lifecycle-fixtures/state.test-fixture';
import { insertRow } from '../../../database/adapters/usage/migrated-usage-database.test-fixture';
import { MissingFormSubmissionException } from '../../forms/errors/missingFormSubmission.exception';
import { ResourceFormsService } from '../../forms/forms.service';
import { ResourceInUseError } from '../errors/resource-in-use.error';
import { usageInternals } from '../sessions/fixtures/compose.test-fixture';

jest.setTimeout(60_000);

/** ATT-1712: the running sessions of a machine decide whether a request is a start or a takeover. */
describe('Start and takeover of a machine with forms', () => {
  const scope = createUsageLifecyclePersistenceAroundExternalFlowsFixture();
  // The "Safety checklist" form of the fixture is the start form; the second one is the takeover form.
  const START_FORM = 11;
  const TAKEOVER_FORM = 12;
  const answers = (...formIds: number[]) => formIds.map((formId) => ({ formId, answers: [] }));

  const sessions = () => scope.source.getRepository(ResourceUsage).find({ order: { id: 'ASC' } });
  const submissions = async () =>
    (await scope.source.getRepository(FormSubmission).find({ order: { id: 'ASC' } })).map(({ formId, action }) => [
      formId,
      action,
    ]);
  const triggers = () => scope.flow.runFlow.mock.calls.map((call) => call[1]);
  const resolve = (forceTakeOver: boolean, resourceId = 1) =>
    scope.usage.resolveStartRequest(resourceId, { forceTakeOver });

  beforeEach(async () => {
    await resetTestFixture(scope);
    await insertRow(scope.source, 'form', { id: TAKEOVER_FORM, name: 'Handover', resourceId: 1 });
    await scope.source.getRepository(Form).update(START_FORM, { isRequiredOnResourceUsageStart: true });
    await scope.source.getRepository(Form).update(TAKEOVER_FORM, { isRequiredOnResourceUsageTakeOver: true });
    const forms = new ResourceFormsService(
      new TypeOrmResourceFormStore(scope.source, unitOfWorkFor(scope.source)),
      {} as never,
    );
    const { resourceFormsService } = usageInternals(scope.usage).preparation as unknown as {
      resourceFormsService: { prepareRequiredSubmissions: jest.Mock };
    };
    resourceFormsService.prepareRequiredSubmissions.mockImplementation((options) =>
      forms.prepareRequiredSubmissions(options),
    );
  });

  afterEach(async () => {
    await closeLifecycleFixture(scope);
    jest.restoreAllMocks();
  });

  describe('on an idle machine with forceTakeOver set', () => {
    it('asks for the start forms and creates no session without them', async () => {
      await expect(scope.usage.startSession(1, scope.users[0], { forceTakeOver: true })).rejects.toBeInstanceOf(
        MissingFormSubmissionException,
      );

      expect(await sessions()).toEqual([]);
      expect(triggers()).toEqual([]);
    });

    it('does not accept the takeover form in place of the start form', async () => {
      await expect(
        scope.usage.startSession(1, scope.users[0], {
          forceTakeOver: true,
          formSubmissions: answers(TAKEOVER_FORM),
        }),
      ).rejects.toBeInstanceOf(MissingFormSubmissionException);

      expect(await sessions()).toEqual([]);
    });

    it.each([true, false])(
      'starts with the start form answered and keeps it as a start submission (allowTakeOver=%s)',
      async (allowTakeOver) => {
        await scope.source.getRepository(Resource).update(1, { allowTakeOver });

        await scope.usage.startSession(1, scope.users[0], {
          forceTakeOver: true,
          formSubmissions: answers(START_FORM, TAKEOVER_FORM),
        });

        expect(await submissions()).toEqual([[START_FORM, ResourceFormAction.START]]);
        expect(triggers()).toEqual([ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED]);
      },
    );
  });

  describe('on a machine in use', () => {
    beforeEach(async () => {
      await scope.usage.startSession(1, scope.users[0], { formSubmissions: answers(START_FORM) });
    });

    it('asks for and keeps the takeover form only', async () => {
      await scope.usage.startSession(1, scope.users[1], {
        forceTakeOver: true,
        formSubmissions: answers(START_FORM, TAKEOVER_FORM),
      });

      expect(await submissions()).toEqual([
        [START_FORM, ResourceFormAction.START],
        [TAKEOVER_FORM, ResourceFormAction.TAKEOVER],
      ]);
      expect(triggers().at(-1)).toBe(ResourceFlowNodeType.INPUT_RESOURCE_USAGE_TAKEOVER);
    });

    it('keeps the flag when resolving the request', async () => {
      await expect(resolve(true)).resolves.toEqual({ forceTakeOver: true });
    });

    it('asks for the start forms when the session ended after the request was resolved', async () => {
      const request = await resolve(true);
      await scope.usage.endSession(1, scope.users[0], {});

      await expect(
        scope.usage.startSession(1, scope.users[1], { ...request, formSubmissions: answers(TAKEOVER_FORM) }),
      ).rejects.toBeInstanceOf(MissingFormSubmissionException);

      expect(await sessions()).toHaveLength(1);
    });
  });

  it('refuses as in use when somebody started after the request was resolved as a start', async () => {
    const request = await resolve(true);
    expect(request).toEqual({ forceTakeOver: false });
    const running = await scope.usage.startSession(1, scope.users[0], { formSubmissions: answers(START_FORM) });

    await expect(
      scope.usage.startSession(1, scope.users[1], {
        ...request,
        formSubmissions: answers(START_FORM, TAKEOVER_FORM),
      }),
    ).rejects.toBeInstanceOf(ResourceInUseError);

    expect((await scope.usage.getActiveSession(1))?.id).toBe(running.id);
    expect(await sessions()).toHaveLength(1);
  });

  it('treats a shared machine with sessions as a start', async () => {
    await scope.source.getRepository(Resource).update(1, { maxParallelSessions: 2 });
    await scope.usage.startSession(1, scope.users[0], { formSubmissions: answers(START_FORM) });

    await expect(resolve(true)).resolves.toEqual({ forceTakeOver: false });
    await expect(
      scope.usage.startSession(1, scope.users[1], { forceTakeOver: true, formSubmissions: answers(TAKEOVER_FORM) }),
    ).rejects.toBeInstanceOf(MissingFormSubmissionException);
  });

  it('resolves an unknown resource as a start and leaves other requests as they are', async () => {
    await expect(resolve(true, 999)).resolves.toEqual({ forceTakeOver: false });
    const request = { notes: 'as is' };
    await expect(scope.usage.resolveStartRequest(1, request)).resolves.toBe(request);
  });
});
