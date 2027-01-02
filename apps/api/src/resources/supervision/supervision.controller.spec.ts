import { EventEmitter } from 'node:events';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { SupervisionController } from './supervision.controller';
import { expectOnlyUserSummaries, sessionWithPrivateUsers } from '../usage/dtos/usage-session-response.test-fixture';

/** ATT-1449: the supervised session a supervisor approves names its users, it does not describe their accounts. */
describe('SupervisionController responses', () => {
  const session = sessionWithPrivateUsers();
  const supervisionService = {
    requestSupervisedSession: jest.fn(async () => session),
    approve: jest.fn(async () => session),
    pendingResourceId: jest.fn(async () => 1),
  };
  const controller = new SupervisionController(
    supervisionService as never,
    {} as never,
    {} as never,
    { assertAllowed: jest.fn() } as never,
    { resolveStartRequest: jest.fn(async (_resourceId: number, dto: object) => dto) } as never,
  );
  const as = (id: number, ...permissions: string[]) =>
    ({ user: { id, effectivePermissions: new Set(permissions) } }) as unknown as AuthenticatedRequest;
  const relations = ['$.user', '$.supervisorUser', '$.project.owner', '$.formSubmissions[0].user'];

  it('answers an approval with user summaries and without the requester billing factor', async () => {
    const response = await controller.approveRequest('request-1', as(3));

    expect(expectOnlyUserSummaries(response)).toEqual(relations);
    expect(response).not.toHaveProperty('billingFactor');
    expect(response).not.toHaveProperty('billingTransaction');
  });

  it('shows the billing factor to a resource manager approving', async () => {
    expect((await controller.approveRequest('request-1', as(3, 'resources.update'))).billingFactor).toBe(80);
  });

  it('answers the requester with user summaries and their own billing factor', async () => {
    const res = Object.assign(new EventEmitter(), { writableEnded: false }) as unknown as Response;
    const response = await controller.requestSupervisedSession(1, { supervisorUserId: 3 } as never, as(2), res);

    expect(expectOnlyUserSummaries(response)).toEqual(relations);
    expect(response.billingFactor).toBe(80);
  });
});
