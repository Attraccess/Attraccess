import { Test, TestingModule } from '@nestjs/testing';
import { ResourceHealthController } from './resource-health.controller';
import { ResourceHealthService } from './resource-health.service';
import { CanManageMaintenanceGuard } from '../maintenances/canManageMaintenance.guard';
import { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';

describe('ResourceHealthController', () => {
  let controller: ResourceHealthController;
  let service: jest.Mocked<ResourceHealthService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ResourceHealthController],
      providers: [
        { provide: ResourceListVisibilityService, useValue: { canSee: jest.fn(async () => true) } },
        {
          provide: ResourceHealthService,
          useValue: {
            getSummary: jest.fn(),
            clearEntry: jest.fn(),
          },
        },
      ],
    })
      .overrideGuard(CanManageMaintenanceGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get(ResourceHealthController);
    service = module.get(ResourceHealthService);
  });

  it('delegates clearResourceHealthEntry to the service', async () => {
    service.clearEntry.mockResolvedValue(undefined);
    await controller.clearResourceHealthEntry(7, 42, {
      user: { id: 4, authenticationMethod: 'api-token', apiTokenId: 8 },
    } as never);
    expect(service.clearEntry).toHaveBeenCalledWith(7, 42, {
      id: 4,
      authenticationMethod: 'api-token',
      apiTokenId: 8,
    });
  });
});
