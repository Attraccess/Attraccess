import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { Auth } from '@attraccess/plugins-backend-sdk';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AnalyticsQueryDto } from './dtos/analyticsQuery.dto';
import { PaginatedResourceUsageResponseDto } from './dtos/paginatedResourceUsageResponse.dto';
import { PaginatedBillingTransactionsResponseDto } from './dtos/paginatedBillingTransactionsResponse.dto';
import { RequiresLicense } from '../license/require-license.decorator';
import { LicenseModuleType } from '../license/license.service';
import { computeNextPage } from '../types/response';
import { PaginatedResourceHoursSummaryResponseDto } from './dtos/resourceHoursSummary.dto';
import { ResourceOperatingDurationsDto } from './dtos/resourceOperatingDurations.dto';
import { ResourceOperatingAttributionSummary } from '../resources/operating-intervals/resource-operating-attribution.service';
import { LICENSE_REFUSAL_RESPONSE_DESCRIPTION } from '../license/license-refused.exception';

@ApiTags('Analytics')
@Controller('analytics')
export class AnalyticsController {
  public constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('resource-usage-hours')
  @Auth('resources.reports.export')
  @ApiResponse({
    status: 200,
    description: 'The resource usage hours in the date range',
    type: PaginatedResourceUsageResponseDto,
  })
  @ApiOperation({
    summary: 'Get the resource usage hours in the date range',
    operationId: 'getResourceUsageHoursInDateRange',
  })
  public async getResourceUsageHoursInDateRange(
    @Query() query: AnalyticsQueryDto,
  ): Promise<PaginatedResourceUsageResponseDto> {
    const { start, end, page, limit } = query;
    const [data, total] = await this.analyticsService.getResourceUsageHoursInDateRange({ start, end }, page, limit);
    return { data, total, page, limit, nextPage: computeNextPage(page, limit, total) };
  }

  @Get('resource-hours-summary')
  @Auth('resources.reports.export')
  @ApiResponse({
    status: 200,
    description:
      'One row per resource with person hours, machine hours with a session and machine running time in the date range',
    type: PaginatedResourceHoursSummaryResponseDto,
  })
  @ApiOperation({
    summary: 'Get the person and machine hours per resource in the date range',
    operationId: 'getResourceHoursSummaryInDateRange',
  })
  public async getResourceHoursSummaryInDateRange(
    @Query() query: AnalyticsQueryDto,
  ): Promise<PaginatedResourceHoursSummaryResponseDto> {
    const { start, end, page, limit } = query;
    const [data, total] = await this.analyticsService.getResourceHoursSummaryInDateRange({ start, end }, page, limit);
    return { data, total, page, limit, nextPage: computeNextPage(page, limit, total) };
  }

  @Post('resource-operating-durations')
  @Auth('resources.reports.export')
  @ApiOperation({
    summary: 'Get exact operating durations for resources in a date range',
    operationId: 'getResourceOperatingDurations',
  })
  @ApiResponse({ status: 200, description: 'Resource operating durations retrieved successfully.' })
  public async getResourceOperatingDurations(
    @Body() body: ResourceOperatingDurationsDto,
  ): Promise<Record<number, ResourceOperatingAttributionSummary>> {
    return this.analyticsService.getResourceOperatingDurations(body.resourceIds, { start: body.start, end: body.end });
  }

  @Get('billing-transactions')
  // Above @Auth so its guard runs after the permission check, not only after sign-in (which LicenseGuard ensures
  // itself): guards run in the order the decorators apply (bottom-up).
  @RequiresLicense(LicenseModuleType.BILLING)
  @Auth('resources.reports.export', 'billing.read')
  @ApiResponse({
    status: 200,
    description: 'The billing transactions in the date range',
    type: PaginatedBillingTransactionsResponseDto,
  })
  @ApiResponse({
    status: 403,
    description: `Forbidden - requires resources.reports.export, billing.read and the 'billing' license module, or ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}`,
  })
  @ApiOperation({
    summary: 'Get the billing transactions in the date range',
    operationId: 'getBillingTransactionsInDateRange',
  })
  public async getBillingTransactionsInDateRange(
    @Query() query: AnalyticsQueryDto,
  ): Promise<PaginatedBillingTransactionsResponseDto> {
    const { start, end, page, limit } = query;
    // Every caller who reaches this endpoint holds resources.reports.export, so the emails are always filled.
    const [data, total] = await this.analyticsService.getBillingTransactionsInDateRange(
      { start, end },
      page,
      limit,
      true,
    );
    return { data, total, page, limit, nextPage: computeNextPage(page, limit, total) };
  }
}
