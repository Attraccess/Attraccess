import { AuthenticatedRequest, DualAuthGuard, EffectivePermissionsGuard } from '@attraccess/plugins-backend-sdk';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import type { UsageStatisticsQueryDto } from './dtos/usageStatisticsQuery.dto';
import { UsageStatisticsController } from './usage-statistics.controller';
import type { UsageStatisticsService } from './usage-statistics.service';

type Route = 'getUsageStatistics' | 'getUsageOverview' | 'getMyUsageStatistics' | 'getMyUsageOverview';

describe('UsageStatisticsController', () => {
  const service = { getStatistics: jest.fn(), getOverview: jest.fn() };
  const controller = new UsageStatisticsController(service as unknown as UsageStatisticsService);
  const query: UsageStatisticsQueryDto = {
    start: new Date('2026-01-01T00:00:00Z'),
    end: new Date('2026-02-01T00:00:00Z'),
    timeZone: 'UTC',
    userIds: [8],
  };

  const canOpen = (route: Route, permissions: string[]) => {
    const handler = UsageStatisticsController.prototype[route];
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual(
      expect.arrayContaining([DualAuthGuard, EffectivePermissionsGuard]),
    );
    const request = { user: { id: 7, effectivePermissions: new Set(permissions) } };
    const context = new ExecutionContextHost([request], UsageStatisticsController, handler);
    return new EffectivePermissionsGuard(new Reflector()).canActivate(context);
  };

  beforeEach(() => jest.resetAllMocks());

  it.each(['getUsageStatistics', 'getUsageOverview'] as const)('requires resources.reports.export for %s', (route) => {
    expect(() => canOpen(route, ['resources.update'])).toThrow('Insufficient permissions');
    expect(canOpen(route, ['resources.reports.export'])).toBe(true);
  });

  it.each(['getMyUsageStatistics', 'getMyUsageOverview'] as const)('opens %s to every signed-in user', (route) => {
    expect(canOpen(route, [])).toBe(true);
  });

  it('gives the own figures of the caller only, whoever the query names', async () => {
    const request = { user: { id: 7 } } as AuthenticatedRequest;

    await controller.getMyUsageStatistics(request, query);
    await controller.getMyUsageOverview(request, query);

    expect(service.getStatistics).toHaveBeenCalledWith(query, [7]);
    expect(service.getOverview).toHaveBeenCalledWith('UTC', 7);
  });

  it('gives the figures of the selected people or of everybody', async () => {
    await controller.getUsageStatistics(query);
    await controller.getUsageStatistics({ ...query, userIds: undefined });
    await controller.getUsageOverview(query);

    expect(service.getStatistics.mock.calls.map(([, userIds]) => userIds)).toEqual([[8], undefined]);
    expect(service.getOverview).toHaveBeenCalledWith('UTC');
  });
});
