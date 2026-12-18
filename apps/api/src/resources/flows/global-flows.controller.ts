import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CreateGlobalFlowDto,
  GlobalFlowDto,
  GlobalFlowSummaryDto,
  ResolveResourceFlowNodeSchemaDto,
  ResourceFlowResponseDto,
  ResourceFlowSaveDto,
  UpdateGlobalFlowDto,
} from './dto/index';
import { ResourceFlowNodeSchemaDto } from './dto/resource-flow-node-schemas-response.dto';
import { GLOBAL_FLOWS, NamedFlowsService } from './named-flows.service';
import { ResourceFlowsService } from './resource-flows.service';
import { LinkReceiverDto } from './dto/link-receiver.dto';
import { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';
import type { FlowRecord } from '@attraccess/application-models';

/** Global flow responses have no `resourceId`: it is always empty for them. */
function toGlobalFlowDto<T extends FlowRecord>({ resourceId: _resourceId, ...flow }: T) {
  return { ...flow, editorMode: 'advanced' as const, scope: 'global' as const };
}

@ApiTags('Global Flows')
@Controller('flows')
@Auth('resources.update')
@ApiResponse({ status: 403, description: 'Insufficient permissions to manage resources' })
export class GlobalFlowsController {
  constructor(
    private readonly flows: NamedFlowsService,
    private readonly canvasRules: ResourceFlowsService,
    private readonly visibility: ResourceListVisibilityService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List global flows', operationId: 'listGlobalFlows' })
  @ApiResponse({ status: 200, type: GlobalFlowSummaryDto, isArray: true })
  async list(): Promise<GlobalFlowSummaryDto[]> {
    const flows = await this.flows.list(GLOBAL_FLOWS);
    return flows.map(toGlobalFlowDto);
  }

  @Post()
  @ApiOperation({ summary: 'Create a global flow', operationId: 'createGlobalFlow' })
  @ApiResponse({ status: 201, type: GlobalFlowDto })
  async create(@Body() body: CreateGlobalFlowDto, @Req() req: AuthenticatedRequest): Promise<GlobalFlowDto> {
    return toGlobalFlowDto(await this.flows.create(GLOBAL_FLOWS, body, auditActorOf(req.user)));
  }

  @Get('node-schemas')
  @ApiOperation({
    summary: 'Get node schemas for global flows',
    description:
      'All node types, core and plugin. Check supportedFlowScopes for "global" to see which can be used in a global flow.',
    operationId: 'getGlobalFlowNodeSchemas',
  })
  @ApiResponse({ status: 200, type: ResourceFlowNodeSchemaDto, isArray: true })
  getNodeSchemas(): Promise<ResourceFlowNodeSchemaDto[]> {
    return this.canvasRules.getNodeSchemas();
  }

  @Get(':flowId')
  @ApiOperation({ summary: 'Get a global flow', operationId: 'getGlobalFlow' })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: GlobalFlowDto })
  @ApiResponse({ status: 404, description: 'Flow not found' })
  async get(@Param('flowId', ParseIntPipe) flowId: number): Promise<GlobalFlowDto> {
    return toGlobalFlowDto(await this.flows.get(GLOBAL_FLOWS, flowId));
  }

  @Patch(':flowId')
  @ApiOperation({
    summary: 'Update a global flow',
    description:
      'Change name, description or the on/off switch. Runs already in progress finish when a flow is turned off.',
    operationId: 'updateGlobalFlow',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: GlobalFlowDto })
  async update(
    @Param('flowId', ParseIntPipe) flowId: number,
    @Body() body: UpdateGlobalFlowDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<GlobalFlowDto> {
    return toGlobalFlowDto(await this.flows.update(GLOBAL_FLOWS, flowId, body, auditActorOf(req.user)));
  }

  @Delete(':flowId')
  @ApiOperation({ summary: 'Delete a global flow with its nodes and edges', operationId: 'deleteGlobalFlow' })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, description: 'Deleted' })
  async delete(@Param('flowId', ParseIntPipe) flowId: number, @Req() req: AuthenticatedRequest): Promise<void> {
    await this.flows.delete(GLOBAL_FLOWS, flowId, auditActorOf(req.user));
  }

  @Get(':flowId/canvas')
  @ApiOperation({ summary: 'Get the canvas of a global flow', operationId: 'getGlobalFlowCanvas' })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: ResourceFlowResponseDto })
  getCanvas(@Param('flowId', ParseIntPipe) flowId: number): Promise<ResourceFlowResponseDto> {
    return this.flows.getCanvas(GLOBAL_FLOWS, flowId);
  }

  @Put(':flowId/canvas')
  @ApiOperation({
    summary: 'Save the canvas of a global flow',
    description:
      'Replaces all nodes and edges. Fails with 400 naming the node when a node cannot be used in global flows.',
    operationId: 'saveGlobalFlowCanvas',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: ResourceFlowResponseDto })
  @ApiResponse({
    status: 400,
    description: 'Invalid request data, unsupported node or a link target that cannot be used',
  })
  @ApiResponse({ status: 403, description: 'A "Send to flow" node targets a resource the user cannot manage' })
  @ApiResponse({ status: 409, description: 'The flow is stopped and the body does not say that it repairs it' })
  saveCanvas(
    @Param('flowId', ParseIntPipe) flowId: number,
    @Body() body: ResourceFlowSaveDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceFlowResponseDto> {
    return this.flows.saveCanvas(GLOBAL_FLOWS, flowId, body, auditActorOf(req.user), (resourceId) =>
      this.visibility.canSee(req.user, resourceId),
    );
  }

  @Get(':flowId/link-receivers')
  @ApiOperation({
    summary: 'List the receive nodes this global flow can send to',
    description:
      'The "Receive from flow" nodes of all global flows and of the flows of the resources the user can see, with the flow each is in and whether that flow is switched on.',
    operationId: 'listGlobalFlowLinkReceivers',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: LinkReceiverDto, isArray: true })
  listLinkReceivers(
    @Param('flowId', ParseIntPipe) flowId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<LinkReceiverDto[]> {
    return this.flows.listLinkReceivers(GLOBAL_FLOWS, flowId, (resourceId) =>
      this.visibility.canSee(req.user, resourceId),
    );
  }

  @Post(':flowId/node-schemas/:nodeType')
  @ApiOperation({
    summary: 'Resolve a plugin flow-node schema in a global flow',
    operationId: 'resolveGlobalFlowNodeSchema',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 201, type: ResourceFlowNodeSchemaDto })
  resolveNodeSchema(
    @Param('flowId', ParseIntPipe) flowId: number,
    @Param('nodeType') nodeType: string,
    @Body() body: ResolveResourceFlowNodeSchemaDto,
  ): Promise<ResourceFlowNodeSchemaDto> {
    return this.flows.resolveNodeSchema(GLOBAL_FLOWS, flowId, nodeType, body.config);
  }

  @Post(':flowId/node-previews/:nodeType')
  @ApiOperation({
    summary: 'Resolve a plugin flow-node preview in a global flow',
    operationId: 'resolveGlobalFlowNodePreview',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 201, type: ResourceFlowNodeSchemaDto })
  resolveNodePreview(
    @Param('flowId', ParseIntPipe) flowId: number,
    @Param('nodeType') nodeType: string,
    @Body() body: ResolveResourceFlowNodeSchemaDto,
  ): Promise<ResourceFlowNodeSchemaDto> {
    return this.flows.resolveNodeSchema(GLOBAL_FLOWS, flowId, nodeType, body.config, 'preview');
  }
}
