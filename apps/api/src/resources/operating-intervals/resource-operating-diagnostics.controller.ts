import { BadRequestException, Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth } from '@attraccess/plugins-backend-sdk';
import { ResourceOperatingDiagnosticsService } from './resource-operating-diagnostics.service';
import {
  OperatingDiagnosticsPageQueryDto,
  OperatingDiagnosticsRangeQueryDto,
} from './dtos/operating-diagnostics-query.dto';
import {
  OperatingDataQualityReportDto,
  OperatingStateDto,
  OperatingTimelineVerificationDto,
  OperatingTransitionPageDto,
} from './dtos/operating-diagnostics-response.dto';
import { ResourceListVisible } from '../visibility/resource-list-visible.interceptor';

/**
 * Admin-facing diagnostics over the machine operating timeline (ATT-1024). Gated on
 * `resources.update`, the same resource-administration permission the sibling operating-attribution
 * endpoint uses.
 */
@ApiTags('Resources')
@ResourceListVisible()
@Controller('resources/:resourceId/operating-diagnostics')
export class ResourceOperatingDiagnosticsController {
  constructor(private readonly diagnosticsService: ResourceOperatingDiagnosticsService) {}

  @Get('state')
  @Auth('resources.update')
  @ApiOperation({
    summary: 'Get the current operating state and open interval of a resource',
    operationId: 'resourceOperatingDiagnosticsGetState',
  })
  @ApiResponse({ status: 200, description: 'Current operating state retrieved successfully.', type: OperatingStateDto })
  getState(@Param('resourceId', ParseIntPipe) resourceId: number): Promise<OperatingStateDto> {
    return this.diagnosticsService.getCurrentState(resourceId);
  }

  @Get('transitions')
  @Auth('resources.update')
  @ApiOperation({
    summary: 'List recent operating-timeline transitions, newest first, paginated by interval row',
    operationId: 'resourceOperatingDiagnosticsGetTransitions',
  })
  @ApiResponse({
    status: 200,
    description: 'Transition history retrieved successfully.',
    type: OperatingTransitionPageDto,
  })
  getTransitions(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Query() query: OperatingDiagnosticsPageQueryDto,
  ): Promise<OperatingTransitionPageDto> {
    return this.diagnosticsService.getTransitionHistory(resourceId, query.page ?? 1, query.limit ?? 20, {
      sortBy: query.sortBy,
      sortDirection: query.sortDirection,
    });
  }

  // Unattributed summaries are served by GET resources/:resourceId/operating-attribution?start&end
  // (ATT-1025/ATT-1027) — the single derivation path; this controller deliberately does not
  // duplicate that endpoint (ATT-1024).

  @Get('data-quality')
  @Auth('resources.update')
  @ApiOperation({
    summary: 'Report operating-timeline data-quality failures for a resource',
    operationId: 'resourceOperatingDiagnosticsGetDataQuality',
  })
  @ApiResponse({
    status: 200,
    description: 'Data-quality report retrieved successfully.',
    type: OperatingDataQualityReportDto,
  })
  getDataQuality(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Query() query: OperatingDiagnosticsRangeQueryDto,
  ): Promise<OperatingDataQualityReportDto> {
    const { to } = this.resolveRange(query);
    return this.diagnosticsService.getDataQualityReport(resourceId, to);
  }

  @Get('verification')
  @Auth('resources.update')
  @ApiOperation({
    summary: 'Recompute derived operating durations from the authoritative timeline and compare',
    operationId: 'resourceOperatingDiagnosticsVerifyTimeline',
  })
  @ApiResponse({
    status: 200,
    description: 'Timeline verification completed successfully.',
    type: OperatingTimelineVerificationDto,
  })
  verifyTimeline(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Query() query: OperatingDiagnosticsRangeQueryDto,
  ): Promise<OperatingTimelineVerificationDto> {
    const { from, to } = this.resolveRange(query);
    return this.diagnosticsService.verifyTimeline(resourceId, from, to);
  }

  private resolveRange(query: OperatingDiagnosticsRangeQueryDto): { from: Date; to: Date } {
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 31 * 24 * 60 * 60_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new BadRequestException('Invalid operating diagnostics time range');
    }
    if (from >= to) {
      throw new BadRequestException('Range start must be before range end');
    }
    return { from, to };
  }
}
