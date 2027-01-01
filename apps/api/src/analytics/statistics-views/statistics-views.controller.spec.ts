import type { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { StatisticsViewsController } from './statistics-views.controller';
import type { StatisticsViewsService } from './statistics-views.service';

const request = (...permissions: string[]) =>
  ({ user: { id: 7, effectivePermissions: new Set(permissions) } }) as unknown as AuthenticatedRequest;

describe('StatisticsViewsController', () => {
  const service = { list: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() };
  const controller = new StatisticsViewsController(service as unknown as StatisticsViewsService);
  const dto = { name: 'x', filters: { period: 'last12m' as const, userIds: [], resourceIds: [] } };

  beforeEach(() => jest.clearAllMocks());

  it('only ever acts for the signed-in user', () => {
    controller.getViews(request());
    controller.deleteView(request(), 3);
    expect(service.list).toHaveBeenCalledWith(7);
    expect(service.delete).toHaveBeenCalledWith(7, 3);
  });

  it.each([
    [[], false],
    [['resources.reports.export'], true],
  ])('with permissions %j lets people be chosen: %s', (permissions, allowed) => {
    controller.createView(request(...permissions), dto);
    controller.updateView(request(...permissions), 3, dto);
    expect(service.create).toHaveBeenCalledWith(7, dto, allowed);
    expect(service.update).toHaveBeenCalledWith(7, 3, dto, allowed);
  });
});
