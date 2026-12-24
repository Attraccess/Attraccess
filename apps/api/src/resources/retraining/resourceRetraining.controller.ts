import { Controller, Get, Param, ParseIntPipe, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { ResourceRetrainingService } from './resourceRetraining.service';
import { RetrainingStatusResponseDto } from './dtos/retrainingStatus.response.dto';
import { ResourceListVisible } from '../visibility/resource-list-visible.interceptor';
import { ResourceUsageService } from '../usage/sessions/resource-usage.service';

// Registered in ResourceUsageModule: it needs the usage service, whose module imports the retraining module.
@ApiTags('Resources')
@ResourceListVisible()
@Controller('resources/:resourceId/retraining')
export class ResourceRetrainingController {
  constructor(
    private readonly resourceRetrainingService: ResourceRetrainingService,
    private readonly resourceUsageService: ResourceUsageService,
  ) {}

  @Get('status')
  @Auth()
  @ApiOperation({
    summary: 'Get the retraining status of the current user for a resource',
    operationId: 'resourceRetrainingGetStatus',
  })
  @ApiResponse({
    status: 200,
    description: 'Retraining status retrieved successfully.',
    type: RetrainingStatusResponseDto,
  })
  async getStatus(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<RetrainingStatusResponseDto> {
    const status = await this.resourceRetrainingService.getResourceRetrainingStatus(resourceId, req.user.id);
    // The status only knows introductions; a role can still let the user start the resource.
    const blocksAccess =
      status.blocksAccess && !(await this.resourceUsageService.canControllResource(resourceId, req.user));
    return {
      hasIntroduction: status.hasIntroduction,
      applies: status.applies,
      isDue: status.isDue,
      blocksAccess,
      dueAt: status.dueAt ? status.dueAt.toISOString() : null,
      reason: status.reason,
    };
  }
}
