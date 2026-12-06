import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import type { FlowRecord } from '@attraccess/application-models';
import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Req,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { SseInstrumentation } from '../../metrics/instrumentation/sse/sse.helper';
import { ResourceListVisible } from '../visibility/resource-list-visible.interceptor';
import {
  CreateResourceFlowDto,
  FlowLogRecordingDto,
  ResolveResourceFlowNodeSchemaDto,
  ResourceFlowDto,
  ResourceFlowLogsResponseDto,
  ResourceFlowResponseDto,
  ResourceFlowSaveDto,
  ResourceFlowSummaryDto,
  UpdateResourceFlowDto,
} from './dto/index';
import { ResourceFlowNodeSchemaDto } from './dto/resource-flow-node-schemas-response.dto';
import { FlowLogRecorderService, ResourceFlowLogEvent } from './logs/flow-log-recorder.service';
import { ResourceFlowExistsGuard } from './resource-flow-exists.guard';
import { flowsOfResource, NamedFlowsService } from './named-flows.service';

function toResourceFlowDto({ id, name, description, enabled, createdAt, updatedAt }: FlowRecord): ResourceFlowDto {
  return { id, name, description, enabled, createdAt, updatedAt };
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
  private readonly logger = new Logger(ResourceNamedFlowsController.name);

  constructor(
    private readonly flows: NamedFlowsService,
    private readonly flowLogs: FlowLogRecorderService,
    private readonly sse: SseInstrumentation,
  ) {}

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
      'Change name, description or the on/off switch. Runs already in progress finish when a flow is turned off.',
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
  saveCanvas(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Body() body: ResourceFlowSaveDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceFlowResponseDto> {
    return this.flows.saveCanvas(flowsOfResource(resourceId), flowId, body, auditActorOf(req.user));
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

  @Get(':flowId/logs')
  @ApiOperation({
    summary: 'Get resource flow logs',
    description:
      'Retrieve the logs of this flow collected by the currently running recording, oldest first. Flow logs are never persisted: the flow editor keeps a recording alive through the keep-alive endpoint while someone works in it, and the recording expires, discarding its logs, 15 minutes after the last renewal. This endpoint neither starts nor extends a recording.',
    operationId: 'getResourceFlowLogs',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: ResourceFlowLogsResponseDto })
  async getLogs(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
  ): Promise<ResourceFlowLogsResponseDto> {
    await this.flows.get(flowsOfResource(resourceId), flowId);
    return this.flowLogs.getLogs(flowId);
  }

  @Get(':flowId/logs/recording')
  @ApiOperation({
    summary: 'Get flow log recording status',
    description:
      'Retrieve only whether a recording is currently active and when it started and expires. Recordings are kept alive by the flow editor through the keep-alive endpoint and expire 15 minutes after the last renewal. Cheap enough to poll: unlike the logs endpoint it never returns the collected entries, and it neither starts nor extends a recording.',
    operationId: 'getFlowLogRecordingStatus',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: FlowLogRecordingDto })
  async getRecording(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
  ): Promise<FlowLogRecordingDto> {
    await this.flows.get(flowsOfResource(resourceId), flowId);
    return this.flowLogs.getStatus(flowId);
  }

  @Post(':flowId/logs/recording/keep-alive')
  @ApiOperation({
    summary: 'Keep flow log recording alive',
    description:
      'Start recording logs of this flow, or extend the running recording, to 15 minutes from now. The flow editor calls this about once a minute while someone is working in it. A renewal never shortens a recording and keeps its start time and collected logs. When no renewal arrives for 15 minutes the recording expires and all collected logs are discarded.',
    operationId: 'keepFlowLogRecordingAlive',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 201, type: FlowLogRecordingDto })
  async keepRecordingAlive(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
  ): Promise<FlowLogRecordingDto> {
    await this.flows.get(flowsOfResource(resourceId), flowId);
    return this.flowLogs.keepAlive(flowId);
  }

  @Sse(':flowId/logs/live')
  @UseGuards(ResourceFlowExistsGuard)
  streamEvents(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
  ): Observable<ResourceFlowLogEvent> {
    this.logger.log(`Client connected to SSE for flow ${flowId} of resource ${resourceId}`);
    const subject = this.flowLogs.subjectFor(flowId);
    setTimeout(() => subject.next({ data: { keepalive: true } }), 100);
    return this.sse.wrap(
      'resource_flows',
      subject.asObservable().pipe(finalize(() => this.flowLogs.releaseSubject(flowId))),
    );
  }
}
