import { Controller, Get, Param, ParseIntPipe, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { ResourceListVisible } from '../visibility/resource-list-visible.interceptor';
import { ResourceStatusDto } from './dtos/resource-status.dto';
import { ResourceStatusService } from './resource-status.service';

@ApiTags('Resources')
@ResourceListVisible()
@Controller('resources/:resourceId/status')
@Auth()
export class ResourceStatusController {
  constructor(private readonly statusService: ResourceStatusService) {}

  @Get()
  @ApiOperation({
    summary: 'Get the status of a resource',
    description:
      'The status compact displays show: maintenance > out_of_order > in_use > free, the same rule as the SCADA feed. ' +
      'Viewers who may not see activity on the resource get maintenance and out_of_order, in_use only for their own ' +
      'session, and otherwise a null status.',
    operationId: 'getResourceStatus',
  })
  @ApiParam({ name: 'resourceId', type: Number })
  @ApiResponse({ status: 200, description: 'The resource status', type: ResourceStatusDto })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({ status: 404, description: 'Resource not found' })
  async getResourceStatus(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceStatusDto> {
    return this.statusService.getStatus(req.user, resourceId);
  }
}
