import { ResourceFlowNodeType, ResourceFormAction, SupervisionMode } from '@attraccess/application-models';
import { Form, FormSubmission, Resource, ResourceUsage, User } from '@attraccess/database-entities';
import { TypeOrmResourceFormStore } from '../../../database/adapters/resources/resource-form-store.adapter';
import { unitOfWorkFor } from '../../../database/adapters/shared-unit-of-work';
import {
  closeLifecycleFixture,
  resetTestFixture,
} from '../../../database/adapters/usage/lifecycle-fixtures/setup.test-fixture';
import { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from '../../../database/adapters/usage/lifecycle-fixtures/state.test-fixture';
import { insertRow } from '../../../database/adapters/usage/migrated-usage-database.test-fixture';
import type { SupervisionUser } from '../../supervision/supervision.types';
import { SupervisionService } from '../../supervision/supervision.service';
import { PreStartService } from '../pre-start/pre-start.service';
import { WebStartStepStore } from '../pre-start/web-start-step.store';
import { MissingFormSubmissionException } from '../../forms/errors/missingFormSubmission.exception';
import { ResourceFormsService } from '../../forms/forms.service';
import { ResourceInUseError } from '../errors/resource-in-use.error';
import { usageInternals } from '../sessions/fixtures/compose.test-fixture';

jest.setTimeout(60_000);

/** ATT-1712: the forms of starts and takeovers. */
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

  describe('uses the start forms on an idle machine', () => {
    it('needs their answers before a session exists', async () => {
      await scope.source.getRepository(Form).update(TAKEOVER_FORM, { isRequiredOnResourceUsageTakeOver: false });

      await expect(scope.usage.startSession(1, scope.users[0], { forceTakeOver: true })).rejects.toBeInstanceOf(
        MissingFormSubmissionException,
      );

      expect(await sessions()).toEqual([]);
      expect(triggers()).toEqual([]);
    });

    it('needs the start form answered', async () => {
      await expect(
        scope.usage.startSession(1, scope.users[0], {
          forceTakeOver: true,
          formSubmissions: answers(TAKEOVER_FORM),
        }),
      ).rejects.toBeInstanceOf(MissingFormSubmissionException);

      expect(await sessions()).toEqual([]);
    });

    it.each([true, false])(
      'starts with them answered and keeps a start submission (allowTakeOver=%s)',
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

  describe('with a pre-start hook', () => {
    const runPreStart = jest.fn();
    let gate: PreStartService;
    const web = { origin: 'web' as const };
    const askedActions = () => runPreStart.mock.calls.map(([context]) => context.action);

    beforeEach(() => {
      runPreStart.mockReset().mockResolvedValue({ decision: 'allow' });
      gate = new PreStartService(
        scope.usage,
        { hasPreStartHooks: () => true, runPreStart } as never,
        new WebStartStepStore({ record: jest.fn() } as never),
        { resolveLanguage: async () => 'en' } as never,
      );
    });

    it('asks it about a start on an idle machine and about a takeover on a machine in use', async () => {
      await gate.gateHttp(1, scope.users[1], await resolve(true), web);
      await scope.usage.startSession(1, scope.users[0], { formSubmissions: answers(START_FORM) });
      await gate.gateHttp(1, scope.users[1], await resolve(true), web);

      expect(askedActions()).toEqual(['start', 'takeover']);
    });

    it('does not carry a confirmation of a takeover over to a start', async () => {
      await scope.usage.startSession(1, scope.users[0], { formSubmissions: answers(START_FORM) });
      const confirmation = { stepKey: 'k1', title: 'Reserved', body: 'Start anyway?' };
      runPreStart.mockResolvedValue({ decision: 'confirm', plugin: 'reservations', confirmation });
      const question = await gate.gateHttp(1, scope.users[1], await resolve(true), web).catch((error) => error);
      const { stepId } = question.getResponse();
      await scope.usage.endSession(1, scope.users[0], {});

      const start = { ...(await resolve(true)), confirmedStepIds: [stepId] };
      const answer = await gate.gateHttp(1, scope.users[1], start, web).catch((error) => error);

      expect(answer.getResponse()).toMatchObject({ code: 'STEP_UNKNOWN' });
    });
  });

  describe('with a supervisor', () => {
    const live = { emitToSupervisor: jest.fn() };
    let supervision: SupervisionService;
    const asUser = (index: number) => scope.users[index] as unknown as SupervisionUser;

    beforeEach(async () => {
      live.emitToSupervisor.mockReset();
      await scope.source.getRepository(Resource).update(1, { supervisionMode: SupervisionMode.SUPERVISION_ALLOWED });
      await scope.source.getRepository(User).save({ username: 'supervisor', email: 'supervisor@example.test' });
      scope.introducers.isIntroducer.mockResolvedValue(true);
      supervision = new SupervisionService(
        scope.usage,
        { getMany: async () => [{ userId: 3, user: {} }] } as never,
        live as never,
        { record: async () => undefined } as never,
        { gateSupervision: async () => undefined } as never,
      );
    });

    /** What the request endpoint stores for a request with forceTakeOver, waiting for the supervisor. */
    const request = async (...formIds: number[]) => {
      const dto = { ...(await resolve(true)), formSubmissions: answers(...formIds), supervisorUserId: 3 };
      const waiting = new Promise<string>((done) =>
        live.emitToSupervisor.mockImplementation((_supervisorId, event) => done(event.requestId)),
      );
      const outcome = supervision.requestSupervisedSession(1, asUser(1), dto).catch((error) => error);
      const requestId = await Promise.race([waiting, outcome]);
      const approve = () => supervision.approve(requestId, { id: 3, username: 'supervisor' });
      return { outcome, approve };
    };

    it('needs the start forms on approval', async () => {
      const { outcome, approve } = await request(TAKEOVER_FORM);

      await expect(approve()).rejects.toBeInstanceOf(MissingFormSubmissionException);

      expect(await outcome).toBeInstanceOf(MissingFormSubmissionException);
      expect(await sessions()).toEqual([]);
    });

    it('refuses the approval as in use when somebody started meanwhile', async () => {
      const { outcome, approve } = await request(START_FORM, TAKEOVER_FORM);
      const running = await scope.usage.startSession(1, scope.users[0], { formSubmissions: answers(START_FORM) });

      await expect(approve()).rejects.toBeInstanceOf(ResourceInUseError);

      expect(await outcome).toBeInstanceOf(ResourceInUseError);
      expect((await scope.usage.getActiveSession(1))?.id).toBe(running.id);
    });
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
    const request = { forceTakeOver: false };
    await expect(scope.usage.resolveStartRequest(1, request)).resolves.toBe(request);
  });
});
