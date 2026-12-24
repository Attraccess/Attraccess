// Who may do what about a session whose device does not do its part, and what its end leaves behind (ATT-1760).
import {
  BillingTransactionItem,
  FormSubmission,
  ResourceMaintenance,
  ResourceMaintenanceRequest,
  User,
} from '@attraccess/database-entities';
import { EndedDespiteDevice, FailedSessionEndAction } from '@attraccess/application-models';
import { unitOfWorkFor } from '../../../database/adapters/shared-unit-of-work';
import { ExternalEffectFailureError } from '../../flows/errors/external-effect-failure.error';
import { FlowExecutionError } from '../../flows/errors/flow-execution.error';
import { ResourceMaintenanceRequestCreatedEvent } from '../../maintenances/events/maintenance-request-created.event';
import { ResourceMaintenanceChangedEvent } from '../../maintenances/events/resource-maintenance-changed.event';
import { NotAllowedToForceEndError } from '../errors/not-allowed-to-force-end.error';
import { OwnSessionFormRequiredError } from '../errors/own-session-form-required.error';
import { SessionEndFailedError } from '../errors/session-end-failed.error';
import { usageInternals } from '../sessions/fixtures/compose.test-fixture';
import { registerFailedSessionEndFixture } from '../../../database/adapters/usage/lifecycle-fixtures/failed-session-end.test-fixture';

jest.setTimeout(60_000);

describe('The end of a session whose device does not answer (persistence)', () => {
  const fixture = registerFailedSessionEndFixture();
  const { scope, owner, manager, sessions, setAction, maintenances, maintenanceRequests, failedEnds, endBy } = fixture;

  const isRunning = async (id: number) => (await sessions().findOneByOrFail({ id })).endTime === null;
  const failOnce = async (id: number) =>
    expect(endBy(manager, { usageId: id })).rejects.toBeInstanceOf(SessionEndFailedError);

  describe('who may force it', () => {
    it.each([
      ['somebody who may edit the machine', ['resources.update'], false],
      ['an introducer or maintainer of the machine', [], true],
    ])('tells %s so, and lets them', async (_who, permissions, maintains) => {
      const { id } = await scope.seedActiveSession();
      const helper = { ...manager, effectivePermissions: new Set(permissions) };
      scope.introducers.canMaintain.mockImplementation(async (_id, userId) => maintains && userId === helper.id);

      await expect(endBy(helper, { usageId: id })).rejects.toMatchObject({
        details: { usageId: id, canForceEnd: true },
      });

      expect(await endBy(helper, { usageId: id, force: true })).toMatchObject({
        endedDespite: EndedDespiteDevice.FORCED,
      });
    });

    it('refuses the supervisor of the session, who may only end it', async () => {
      const { id } = await scope.seedActiveSession();
      const supervisor = { ...manager, effectivePermissions: new Set<string>() };
      await sessions().update(id, { supervisorUserId: supervisor.id });

      await expect(endBy(supervisor, { usageId: id })).rejects.toMatchObject({ details: { canForceEnd: false } });
      await expect(endBy(supervisor, { usageId: id, force: true })).rejects.toBeInstanceOf(NotAllowedToForceEndError);

      expect(await isRunning(id)).toBe(true);
      expect(await failedEnds(id)).toBe(1);
    });

    it('refuses managers whose account was disabled since they tapped their card', async () => {
      const { id } = await scope.seedActiveSession();
      const disabled = { ...manager, isDisabled: true };

      await expect(endBy(disabled, { usageId: id })).rejects.toMatchObject({ details: { canForceEnd: false } });
      await expect(endBy(disabled, { usageId: id, force: true })).rejects.toBeInstanceOf(NotAllowedToForceEndError);
      expect(await isRunning(id)).toBe(true);
    });

    it('does not let managers skip the form of their own session by forcing its end', async () => {
      const { id } = await scope.seedActiveSession();
      const managingOwner = { ...owner, effectivePermissions: new Set(['resources.update']) };

      await expect(endBy(managingOwner, { force: true, skipForms: true })).rejects.toBeInstanceOf(
        OwnSessionFormRequiredError,
      );

      expect(scope.flow.runFlow).not.toHaveBeenCalled();
      expect(await isRunning(id)).toBe(true);
    });
  });

  it('keeps form answers and billing items of the flow once, only from the try that ended the session', async () => {
    await scope.seedActiveSession();
    const collectFinal = jest.spyOn(usageInternals(scope.usage).lifecycle, 'collectFinal');
    scope.flow.runFlow.mockImplementation(async (resourceId, _trigger, payload, _manager, { lifecycleAttemptId }) => {
      await scope.usage.stageLifecycleBillingItem(lifecycleAttemptId, resourceId, payload.id, scope.draftItem);
      throw fixture.unreachable();
    });
    const answers = () => scope.source.getRepository(FormSubmission).count();
    // The flow adds 3 to the 7 already on the bill.
    const billed = async () =>
      (await scope.source.getRepository(BillingTransactionItem).find()).map(({ quantity }) => quantity);

    await expect(endBy(owner)).rejects.toBeInstanceOf(SessionEndFailedError);
    expect([await answers(), await billed()]).toEqual([0, [7]]);
    expect(collectFinal).not.toHaveBeenCalled();

    await endBy(owner);
    expect([await answers(), await billed()]).toEqual([1, [10]]);
    // The meter is often on the device that just failed, and a person waits: retries of its reading end soon.
    expect(collectFinal.mock.calls).toEqual([[expect.any(Number), expect.any(Date), expect.any(Date)]]);
  });

  it('ends the session as usual when the device is back for the second try', async () => {
    const { id } = await scope.seedActiveSession();
    await failOnce(id);
    scope.flow.runFlow.mockResolvedValue([]);

    expect(await endBy(owner)).not.toHaveProperty('endedDespite');

    expect(await isRunning(id)).toBe(false);
    expect(await maintenanceRequests()).toEqual([]);
    expect(await maintenances()).toEqual([]);
    expect(fixture.endedAudits()).toHaveLength(1);
    expect(fixture.endedAudits()[0].details).not.toHaveProperty('endedDespite');
  });

  it('ends, bills and asks for maintenance once when two people try a second time together', async () => {
    const { id } = await scope.seedActiveSession();
    await failOnce(id);

    const results = await Promise.allSettled([endBy(owner), endBy(manager, { usageId: id })]);

    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await isRunning(id)).toBe(false);
    expect(await maintenanceRequests()).toHaveLength(1);
    expect(scope.billing.chargeForResourceUsage).toHaveBeenCalledTimes(1);
    expect(fixture.endedAudits()).toHaveLength(1);
  });

  it('writes the request of an automatic end in the language of the session owner', async () => {
    await scope.source.getRepository(User).update(owner.id, { locale: 'de' });
    const { id } = await scope.seedActiveSession();
    await sessions().update(id, { autoEndAt: new Date(Date.now() - 1_000) });
    await expect(scope.usage.endSessionAutomatically(1, id)).rejects.toBeInstanceOf(SessionEndFailedError);

    const collectFinal = jest.spyOn(usageInternals(scope.usage).lifecycle, 'collectFinal');
    await scope.usage.endSessionAutomatically(1, id);

    // Nobody waits for the answer, so the meter gets all its tries.
    expect(collectFinal.mock.calls).toEqual([[expect.any(Number), expect.any(Date), undefined]]);
    expect((await maintenanceRequests()).map(({ reason }) => reason)).toEqual([
      expect.stringContaining('möglicherweise noch eingeschaltet'),
    ]);
  });

  it.each([
    ['maintenance', FailedSessionEndAction.START_MAINTENANCE],
    ['maintenance request', FailedSessionEndAction.REQUEST_MAINTENANCE],
  ])('leaves no %s behind when the end fails after writing it', async (_what, action) => {
    await setAction(action);
    const { id } = await scope.seedActiveSession();
    await failOnce(id);
    const announced = jest.fn();
    scope.events.on(ResourceMaintenanceRequestCreatedEvent.EVENT_NAME, announced);
    scope.events.on(ResourceMaintenanceChangedEvent.EVENT_NAME, announced);
    const writtenBefore: number[] = [];
    fixture.audit().record.mockImplementationOnce(async (_event, transaction) => {
      // The same transaction sees the row, so there was something to roll back.
      const rows = unitOfWorkFor(scope.source).handleOf(transaction);
      writtenBefore.push((await rows.count(ResourceMaintenance)) + (await rows.count(ResourceMaintenanceRequest)));
      throw new Error('audit down');
    });

    await expect(endBy(owner)).rejects.toThrow('audit down');

    expect(writtenBefore).toEqual([1]);
    expect(await maintenanceRequests()).toEqual([]);
    expect(await maintenances()).toEqual([]);
    expect(announced).not.toHaveBeenCalled();
    expect(await isRunning(id)).toBe(true);
    expect(await fixture.attempts()).toBe(0);
  });

  it('neither counts nor overrides a device step that failed on a mistake in the flow', async () => {
    const { id } = await scope.seedActiveSession();
    const mistake = new FlowExecutionError('Template helper "divide" cannot divide by zero');
    scope.flow.runFlow.mockRejectedValue(
      new ExternalEffectFailureError('step failed', new Error('node failed', { cause: mistake })),
    );

    for (let tries = 0; tries < 3; tries++) {
      await expect(endBy(manager, { usageId: id, force: tries === 2 })).rejects.toBe(mistake);
    }

    expect(await failedEnds(id)).toBe(0);
    expect(await isRunning(id)).toBe(true);
    expect(await maintenanceRequests()).toEqual([]);
  });
});
