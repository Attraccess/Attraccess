import { Auth, AuthenticatedRequest, ResourceFlowNodeType } from '@attraccess/plugins-backend-sdk';
import { ResourceFlowNodeResponseDto } from './dto/resource-flow-node-record-response.dto';

import type { FlowNodeRecord } from '@attraccess/application-models';

import { Controller, Get, Param, ParseIntPipe, Post, Req } from '@nestjs/common';

import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';

import { SharedMachineFlowWarningDto } from './dto/index';

import { ResourceFlowsExecutorService } from './execution/resource-flows-executor.service';

import { ResourceFlowsService } from './resource-flows.service';
import { ResourceFlowNodeSchemaDto } from './dto/resource-flow-node-schemas-response.dto';
import { ResourceListVisible } from '../visibility/resource-list-visible.interceptor';

/**
 * What concerns all flows of a resource at once: the buttons and warnings of its enabled flows and the node catalogue.
 * The flows themselves are managed by `ResourceNamedFlowsController`.
 */
@ApiTags('Resource Flows')
@ResourceListVisible()
@Controller('resources/:resourceId/flow')
@Auth('resources.update')
export class ResourceFlowsController {
  constructor(
    protected readonly resourceFlowsService: ResourceFlowsService,
    protected readonly resourceFlowsExecutorService: ResourceFlowsExecutorService,
  ) {}

  @Post('/buttons/:buttonId/press')
  @Auth()
  @ApiOperation({
    summary: 'Press a button',
    description: 'Press a button to trigger the flow',
    operationId: 'pressButton',
  })
  @ApiParam({
    name: 'buttonId',
    description: 'The ID of the button to press',
    type: 'string',
    example: 'lsHVcGBwIbOGxez5fBM68',
  })
  @ApiResponse({
    status: 200,
    description: 'Button pressed successfully',
    schema: {
      type: 'object',
      properties: {
        message: { type: 'string', example: 'OK' },
      },
    },
  })
  @ApiResponse({
    status: 404,
    description: 'UNKNOWN_BUTTON_ID',
  })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions to manage resources',
  })
  async pressButton(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('buttonId') buttonId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    await this.resourceFlowsExecutorService.pressButton(resourceId, buttonId, req.user.id);
    return 'OK';
  }

  @Get('/buttons')
  @Auth()
  @ApiOperation({
    summary: 'Get buttons',
    description:
      "Get the buttons of the resource's enabled flows that nobody edits, plus those of a test waiting in the flow editor",
    operationId: 'getButtons',
  })
  @ApiParam({
    name: 'resourceId',
    description: 'The ID of the resource to get buttons for',
    type: 'integer',
    example: 1,
  })
  @ApiResponse({
    status: 200,
    description: 'Buttons retrieved successfully',
    type: ResourceFlowNodeResponseDto,
    isArray: true,
  })
  @ApiResponse({
    status: 404,
    description: 'Resource not found',
  })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions to manage resources',
  })
  async getButtons(@Param('resourceId', ParseIntPipe) resourceId: number): Promise<FlowNodeRecord[]> {
    // While a test waits, the buttons of its unsaved canvas start it: they show in place of the paused flow's.
    const [saved, tested] = await Promise.all([
      this.resourceFlowsService.getNodes(resourceId, ResourceFlowNodeType.INPUT_BUTTON),
      this.resourceFlowsExecutorService.findTestButtons(resourceId),
    ]);
    const savedIds = new Set(saved.map((node) => node.id));
    return [...saved, ...tested.filter((node) => !savedIds.has(node.id))];
  }

  @Get('shared-machine-warnings')
  @ApiOperation({
    summary: 'Get flows that ignore the number of active sessions',
    description:
      'Lists the session start, stop, takeover and project change triggers of the enabled resource and global flows that lead to an external effect (device actions, plugin outputs) without an IF node checking activeSessions. Relevant when several people may use the machine at the same time.',
    operationId: 'getSharedMachineFlowWarnings',
  })
  @ApiResponse({
    status: 200,
    description: 'Affected triggers retrieved successfully',
    type: SharedMachineFlowWarningDto,
    isArray: true,
  })
  async getSharedMachineFlowWarnings(
    @Param('resourceId', ParseIntPipe) resourceId: number,
  ): Promise<SharedMachineFlowWarningDto[]> {
    return await this.resourceFlowsService.getSharedMachineFlowWarnings(resourceId);
  }

  @Get('node-schemas')
  @ApiOperation({
    summary: 'Get node schemas',
    description: 'Get the schemas for all node types',
    operationId: 'getNodeSchemas',
  })
  @ApiResponse({
    status: 200,
    description: 'Node schemas retrieved successfully',
    type: ResourceFlowNodeSchemaDto,
    isArray: true,
  })
  public async getNodeSchemas(
    @Param('resourceId', ParseIntPipe) resourceId: number,
  ): Promise<ResourceFlowNodeSchemaDto[]> {
    return await this.resourceFlowsService.getNodeSchemas(resourceId);
  }
}
