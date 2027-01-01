import { createMock } from '@golevelup/ts-jest';
import { IntroductionHistoryAction } from '@attraccess/application-models';
import { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { UserResourceAccessService } from './userResourceAccess.service';
import { UserIntroductionsController } from './userIntroductions.controller';

describe('UserIntroductionsController', () => {
  const createdAt = new Date('2030-01-01T00:00:00Z');
  const changedAt = new Date('2030-02-01T00:00:00Z');
  const resource = { id: 1, name: 'Laser' };
  const resourceGroup = { id: 2, name: 'Wood', resources: [{ id: 3, name: 'Saw' }] };

  it('tells granted, revoked and never granted introductions apart', async () => {
    const service = createMock<UserResourceAccessService>();
    service.getIntroductions.mockResolvedValue([
      {
        id: 10,
        resource,
        resourceGroup: null,
        latest: { action: IntroductionHistoryAction.GRANT, comment: null, createdAt: changedAt },
        hasRetrainingRule: true,
        isRetrainingDue: true,
        createdAt,
      },
      {
        id: 11,
        resource: null,
        resourceGroup,
        latest: { action: IntroductionHistoryAction.REVOKE, comment: 'Missed it', createdAt: changedAt },
        hasRetrainingRule: true,
        isRetrainingDue: false,
        createdAt,
      },
      {
        id: 12,
        resource,
        resourceGroup: null,
        latest: null,
        hasRetrainingRule: false,
        isRetrainingDue: false,
        createdAt,
      },
    ]);

    const request = createMock<AuthenticatedRequest>({ user: { id: 1 } });

    await expect(new UserIntroductionsController(service).getMany(7, request)).resolves.toEqual([
      { id: 10, resource, resourceGroup: null, isGranted: true, isRetrainingDue: true, changedAt, comment: null },
      {
        id: 11,
        resource: null,
        resourceGroup,
        isGranted: false,
        isRetrainingDue: false,
        changedAt,
        comment: 'Missed it',
      },
      {
        id: 12,
        resource,
        resourceGroup: null,
        isGranted: false,
        isRetrainingDue: false,
        changedAt: createdAt,
        comment: null,
      },
    ]);
    expect(service.getIntroductions).toHaveBeenCalledWith(7, request.user);
  });
});
