import { createMock } from '@golevelup/ts-jest';
import { IntroductionHistoryAction } from '@attraccess/application-models';
import { ResourceIntroductionsService } from './resouceIntroductions.service';
import { UserIntroductionsController } from './userIntroductions.controller';

describe('UserIntroductionsController', () => {
  const createdAt = new Date('2030-01-01T00:00:00Z');
  const changedAt = new Date('2030-02-01T00:00:00Z');
  const resource = { id: 1, name: 'Laser' };
  const resourceGroup = { id: 2, name: 'Wood', resources: [{ id: 3, name: 'Saw' }] };

  it('tells granted, revoked and never granted introductions apart', async () => {
    const service = createMock<ResourceIntroductionsService>();
    service.getManyOfUser.mockResolvedValue([
      {
        id: 10,
        resource,
        resourceGroup: null,
        latest: { action: IntroductionHistoryAction.GRANT, comment: null, createdAt: changedAt },
        createdAt,
      },
      {
        id: 11,
        resource: null,
        resourceGroup,
        latest: { action: IntroductionHistoryAction.REVOKE, comment: 'Missed it', createdAt: changedAt },
        createdAt,
      },
      { id: 12, resource, resourceGroup: null, latest: null, createdAt },
    ]);

    await expect(new UserIntroductionsController(service).getMany(7)).resolves.toEqual([
      { id: 10, resource, resourceGroup: null, isGranted: true, changedAt, comment: null },
      { id: 11, resource: null, resourceGroup, isGranted: false, changedAt, comment: 'Missed it' },
      { id: 12, resource, resourceGroup: null, isGranted: false, changedAt: createdAt, comment: null },
    ]);
    expect(service.getManyOfUser).toHaveBeenCalledWith(7);
  });
});
