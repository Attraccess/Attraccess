import { ProjectChangeMode, ResourceFormAction } from '@attraccess/application-models';
import { Form, FormSubmission, Project, ResourceUsage } from '@attraccess/database-entities';
import { BadRequestException } from '@nestjs/common';
import { unitOfWorkFor } from '../../../database/adapters/shared-unit-of-work';
import { TypeOrmResourceFormStore } from '../../../database/adapters/resources/resource-form-store.adapter';
import {
  closeLifecycleFixture,
  resetTestFixture,
} from '../../../database/adapters/usage/lifecycle-fixtures/setup.test-fixture';
import { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from '../../../database/adapters/usage/lifecycle-fixtures/state.test-fixture';
import { ResourceFormsService } from '../../forms/forms.service';
import { usageInternals } from '../sessions/fixtures/compose.test-fixture';

jest.setTimeout(60_000);

/**
 * ATT-1421: each way of changing the project of a running session asks for the forms flagged for it, as the real
 * forms service reads them from the database: a whole move for project-reassign forms, a split for project-switch ones.
 */
describe('The forms a project change of a running session asks for', () => {
  const scope = createUsageLifecyclePersistenceAroundExternalFlowsFixture();
  // The "Safety checklist" form of the machine, which the fixture stores.
  const FORM_ID = 11;

  const usages = () => scope.source.getRepository(ResourceUsage).find({ order: { id: 'ASC' } });
  const submissions = () => scope.source.getRepository(FormSubmission).find({ order: { id: 'ASC' } });
  const change = (mode: ProjectChangeMode, formSubmissions?: { formId: number; answers: never[] }[]) =>
    scope.usage.switchSessionProject(1, scope.users[0], { mode, projectId: 2, formSubmissions });

  /** The real forms service on the test database answers what the usage service asks for. */
  const useRealForms = () => {
    const forms = new ResourceFormsService(
      new TypeOrmResourceFormStore(scope.source, unitOfWorkFor(scope.source)),
      {} as never,
    );
    const { resourceFormsService } = usageInternals(scope.usage).projectReassign as unknown as {
      resourceFormsService: { prepareRequiredSubmissions: jest.Mock };
    };
    resourceFormsService.prepareRequiredSubmissions.mockImplementation((options) =>
      forms.prepareRequiredSubmissions(options),
    );
  };

  beforeEach(async () => {
    await resetTestFixture(scope);
    await scope.source.getRepository(Project).save([
      { id: 1, name: 'Old project', owner: scope.users[0] },
      { id: 2, name: 'New project', owner: scope.users[0] },
    ]);
    useRealForms();
  });

  afterEach(async () => {
    await closeLifecycleFixture(scope);
    jest.restoreAllMocks();
  });

  describe.each([
    [
      'project-reassign',
      { isRequiredOnResourceUsageProjectReassign: true },
      ProjectChangeMode.WHOLE_SESSION,
      ProjectChangeMode.SPLIT,
    ],
    [
      'project-switch',
      { isRequiredOnResourceUsageProjectSwitch: true },
      ProjectChangeMode.SPLIT,
      ProjectChangeMode.WHOLE_SESSION,
    ],
  ])('a form required only on %s', (_flag, flags, asking, notAsking) => {
    beforeEach(async () => {
      await scope.source.getRepository(Form).update(FORM_ID, flags);
      await scope.usage.startSession(1, scope.users[0], { projectId: 1 });
    });

    it(`refuses a ${asking} change without its answers with a 400, and changes nothing`, async () => {
      const before = await usages();

      const refused = change(asking);

      await expect(refused).rejects.toBeInstanceOf(BadRequestException);
      await expect(refused).rejects.toMatchObject({ status: 400 });
      expect(await usages()).toEqual(before);
      expect(await submissions()).toEqual([]);
    });

    it(`makes a ${asking} change with its answers and keeps them`, async () => {
      await expect(change(asking, [{ formId: FORM_ID, answers: [] }])).resolves.toMatchObject({ projectId: 2 });

      const expectedAction =
        asking === ProjectChangeMode.WHOLE_SESSION
          ? ResourceFormAction.PROJECT_REASSIGN
          : ResourceFormAction.PROJECT_SWITCH;
      expect((await submissions()).map(({ formId, action }) => [formId, action])).toEqual([[FORM_ID, expectedAction]]);
    });

    it(`makes a ${notAsking} change without asking for it`, async () => {
      await expect(change(notAsking)).resolves.toMatchObject({ projectId: 2 });

      expect(await submissions()).toEqual([]);
    });
  });
});
