import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import type { FlowRecord } from '@attraccess/application-models';
import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { ResourceListVisible } from '../visibility/resource-list-visible.interceptor';
import {
  CreateResourceFlowDto,
  ResolveResourceFlowNodeSchemaDto,
  ResourceFlowDto,
  ResourceFlowResponseDto,
  ResourceFlowSaveDto,
  ResourceFlowSummaryDto,
  UpdateResourceFlowDto,
} from './dto/index';
import { LinkReceiverDto } from './dto/link-receiver.dto';
import { ResourceFlowNodeSchemaDto } from './dto/resource-flow-node-schemas-response.dto';
import { flowsOfResource, NamedFlowsService } from './named-flows.service';

function toResourceFlowDto({
  id,
  name,
  description,
  enabled,
  editorMode,
  stopped,
  createdAt,
  updatedAt,
}: FlowRecord): ResourceFlowDto {
  return { id, name, description, enabled, editorMode, stopped, createdAt, updatedAt };
}

/** The named flows of one resource. A flow of another resource, or a global flow, is not found here. */
@ApiTags('Resource Flows')
@ResourceListVisible()
@Controller('resources/:resourceId/flows')
@Auth('resources.update')
@ApiParam({ name: 'resourceId', type: 'integer' })
@ApiResponse({ status: 403, description: 'Insufficient permissions to manage resources' })
@ApiResponse({ status: 404, description: 'Resource or flow not found' })
export class ResourceNamedFlowsController {
  constructor(private readonly flows: NamedFlowsService) {}

  @Get()
  @ApiOperation({ summary: 'List the flows of a resource', operationId: 'listResourceFlows' })
  @ApiResponse({ status: 200, type: ResourceFlowSummaryDto, isArray: true })
  async list(@Param('resourceId', ParseIntPipe) resourceId: number): Promise<ResourceFlowSummaryDto[]> {
    const flows = await this.flows.list(flowsOfResource(resourceId));
    return flows.map((flow) => ({ ...toResourceFlowDto(flow), nodeCount: flow.nodeCount }));
  }

  @Post()
  @ApiOperation({ summary: 'Create a flow of a resource', operationId: 'createResourceFlow' })
  @ApiResponse({ status: 201, type: ResourceFlowDto })
  async create(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Body() body: CreateResourceFlowDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceFlowDto> {
    return toResourceFlowDto(await this.flows.create(flowsOfResource(resourceId), body, auditActorOf(req.user)));
  }

  @Get(':flowId')
  @ApiOperation({ summary: 'Get a flow of a resource', operationId: 'getResourceFlow' })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: ResourceFlowDto })
  async get(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
  ): Promise<ResourceFlowDto> {
    return toResourceFlowDto(await this.flows.get(flowsOfResource(resourceId), flowId));
  }

  @Patch(':flowId')
  @ApiOperation({
    summary: 'Update a flow of a resource',
    description:
      'Change name, description, the on/off switch or the editor mode (simple only when the wizard shows the whole graph). Runs already in progress finish when a flow is turned off.',
    operationId: 'updateResourceFlow',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: ResourceFlowDto })
  async update(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Body() body: UpdateResourceFlowDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceFlowDto> {
    const flow = await this.flows.update(flowsOfResource(resourceId), flowId, body, auditActorOf(req.user));
    return toResourceFlowDto(flow);
  }

  @Delete(':flowId')
  @ApiOperation({ summary: 'Delete a flow with its nodes and edges', operationId: 'deleteResourceFlow' })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, description: 'Deleted' })
  async delete(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    await this.flows.delete(flowsOfResource(resourceId), flowId, auditActorOf(req.user));
  }

  @Get(':flowId/canvas')
  @ApiOperation({
    summary: 'Get the canvas of a resource flow',
    description: 'All nodes and edges of the flow, with validation errors of nodes whose configuration is invalid.',
    operationId: 'getResourceFlowCanvas',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: ResourceFlowResponseDto })
  getCanvas(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
  ): Promise<ResourceFlowResponseDto> {
    return this.flows.getCanvas(flowsOfResource(resourceId), flowId);
  }

  @Put(':flowId/canvas')
  @ApiOperation({
    summary: 'Save the canvas of a resource flow',
    description:
      'Replaces all nodes and edges of the flow. May include validation errors for individual nodes that have invalid configuration.',
    operationId: 'saveResourceFlowCanvas',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: ResourceFlowResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid request data, unsupported node, or ids used by another flow' })
  @ApiResponse({ status: 409, description: 'The flow is stopped and the body does not say that it repairs it' })
  saveCanvas(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Body() body: ResourceFlowSaveDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceFlowResponseDto> {
    return this.flows.saveCanvas(flowsOfResource(resourceId), flowId, body, auditActorOf(req.user));
  }

  @Get(':flowId/link-receivers')
  @ApiOperation({
    summary: 'List the receive nodes this flow can send to',
    description:
      'The "Receive from flow" nodes of all flows of this resource (this flow included) and of the global flows, with the flow each is in and whether that flow is switched on.',
    operationId: 'listResourceFlowLinkReceivers',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: LinkReceiverDto, isArray: true })
  listLinkReceivers(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
  ): Promise<LinkReceiverDto[]> {
    return this.flows.listLinkReceivers(flowsOfResource(resourceId), flowId, async () => true);
  }

  @Post(':flowId/node-schemas/:nodeType')
  @ApiOperation({
    summary: 'Resolve a plugin flow-node schema',
    description: 'Build a plugin flow-node configuration schema from the current configuration.',
    operationId: 'resolveNodeSchema',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 201, type: ResourceFlowNodeSchemaDto })
  resolveNodeSchema(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Param('nodeType') nodeType: string,
    @Body() body: ResolveResourceFlowNodeSchemaDto,
  ): Promise<ResourceFlowNodeSchemaDto> {
    return this.flows.resolveNodeSchema(flowsOfResource(resourceId), flowId, nodeType, body.config);
  }

  @Post(':flowId/node-previews/:nodeType')
  @ApiOperation({
    summary: 'Resolve a plugin flow-node preview',
    description: 'Resolve a canvas summary without editor-only schema lookups.',
    operationId: 'resolveNodePreview',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 201, type: ResourceFlowNodeSchemaDto })
  resolveNodePreview(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Param('nodeType') nodeType: string,
    @Body() body: ResolveResourceFlowNodeSchemaDto,
  ): Promise<ResourceFlowNodeSchemaDto> {
    return this.flows.resolveNodeSchema(flowsOfResource(resourceId), flowId, nodeType, body.config, 'preview');
  }
}
