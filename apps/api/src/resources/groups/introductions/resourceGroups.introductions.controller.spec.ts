import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { IsResourceGroupIntroducerGuard } from './isIntroducerGuard';
import { ResourceGroupsIntroductionsController } from './resourceGroups.introductions.controller';
import { ResourceGroupsIntroductionsService } from './resourceGroups.introductions.service';

describe('ResourceGroupsIntroductionsController', () => {
  let controller: ResourceGroupsIntroductionsController;
  const resourceGroupsIntroductionsService = { grant: jest.fn(), revoke: jest.fn() };

  beforeEach(() => {
    jest.resetAllMocks();
    controller = new ResourceGroupsIntroductionsController(
      resourceGroupsIntroductionsService as ResourceGroupsIntroductionsService,
    );
  });

  it.each(['getMany', 'getHistory', 'grant', 'revoke'] as const)('checks the introducer role on %s', (action) => {
    const handler = ResourceGroupsIntroductionsController.prototype[action];
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(IsResourceGroupIntroducerGuard);
  });

  it.each(['grant', 'revoke'] as const)('delegates the authenticated user on introduction %s', async (action) => {
    const data = { comment: 'Approved' };
    const req = { user: { id: 9 } } as AuthenticatedRequest;
    resourceGroupsIntroductionsService[action].mockResolvedValue({
      id: 1,
      introductionId: 2,
      action: 'grant',
      performedByUserId: 9,
      comment: 'Approved',
      createdAt: new Date(),
    });

    await controller[action](5, 3, data, req);

    expect(resourceGroupsIntroductionsService[action]).toHaveBeenCalledWith(5, 3, data, {
      performedByUserId: 9,
      authenticationMethod: undefined,
      apiTokenId: undefined,
    });
  });
});
