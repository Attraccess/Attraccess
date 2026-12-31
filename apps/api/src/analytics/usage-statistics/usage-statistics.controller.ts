import { Controller, Get, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { UsageOverviewDto, UsageStatisticsDto } from './dtos/usageStatistics.dto';
import {
  MyUsageStatisticsQueryDto,
  UsageOverviewQueryDto,
  UsageStatisticsQueryDto,
} from './dtos/usageStatisticsQuery.dto';
import { UsageStatisticsService } from './usage-statistics.service';

@ApiTags('Analytics')
@Controller('analytics/usage-statistics')
export class UsageStatisticsController {
  public constructor(private readonly usageStatisticsService: UsageStatisticsService) {}

  @Get()
  @Auth('resources.reports.export')
  @ApiOperation({
    summary: 'Get usage statistics of all or selected members in the date range',
    operationId: 'getUsageStatistics',
  })
  @ApiResponse({ status: 200, description: 'Rankings, totals and trends in the date range', type: UsageStatisticsDto })
  public async getUsageStatistics(@Query() query: UsageStatisticsQueryDto): Promise<UsageStatisticsDto> {
    return this.usageStatisticsService.getStatistics(query, query.userIds);
  }

  @Get('me')
  @Auth()
  @ApiOperation({
    summary: 'Get your own usage statistics in the date range, compared with the anonymous community',
    operationId: 'getMyUsageStatistics',
  })
  @ApiResponse({ status: 200, description: 'Your own usage in the date range', type: UsageStatisticsDto })
  public async getMyUsageStatistics(
    @Req() request: AuthenticatedRequest,
    @Query() query: MyUsageStatisticsQueryDto,
  ): Promise<UsageStatisticsDto> {
    return this.usageStatisticsService.getStatistics(query, [request.user.id]);
  }

  @Get('overview')
  @Auth('resources.reports.export')
  @ApiOperation({ summary: 'Get the usage of all members today and this year', operationId: 'getUsageOverview' })
  @ApiResponse({ status: 200, description: 'Totals of today and this year', type: UsageOverviewDto })
  public async getUsageOverview(@Query() { timeZone }: UsageOverviewQueryDto): Promise<UsageOverviewDto> {
    return this.usageStatisticsService.getOverview(timeZone);
  }

  @Get('me/overview')
  @Auth()
  @ApiOperation({ summary: 'Get your own usage today and this year', operationId: 'getMyUsageOverview' })
  @ApiResponse({ status: 200, description: 'Your totals of today and this year', type: UsageOverviewDto })
  public async getMyUsageOverview(
    @Req() request: AuthenticatedRequest,
    @Query() { timeZone }: UsageOverviewQueryDto,
  ): Promise<UsageOverviewDto> {
    return this.usageStatisticsService.getOverview(timeZone, request.user.id);
  }
}
