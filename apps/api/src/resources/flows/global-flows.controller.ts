import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { Body, Controller, Delete, Get, Logger, Param, ParseIntPipe, Patch, Post, Put, Req, Sse } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { SseInstrumentation } from '../../metrics/instrumentation/sse/sse.helper';
import {
  CreateGlobalFlowDto,
  FlowLogRecordingDto,
  GlobalFlowDto,
  GlobalFlowSummaryDto,
  ResolveResourceFlowNodeSchemaDto,
  ResourceFlowLogsResponseDto,
  ResourceFlowResponseDto,
  ResourceFlowSaveDto,
  UpdateGlobalFlowDto,
} from './dto/index';
import { ResourceFlowNodeSchemaDto } from './dto/resource-flow-node-schemas-response.dto';
import { GLOBAL_FLOWS, NamedFlowsService } from './named-flows.service';
import { FlowLogRecorderService, ResourceFlowLogEvent } from './logs/flow-log-recorder.service';
import { ResourceFlowsService } from './resource-flows.service';
import type { FlowRecord } from '@attraccess/application-models';

/** Global flow responses have no `resourceId`: it is always empty for them. */
function toGlobalFlowDto<T extends FlowRecord>({ resourceId: _resourceId, ...flow }: T) {
  return { ...flow, scope: 'global' as const };
}

@ApiTags('Global Flows')
@Controller('flows')
@Auth('resources.update')
@ApiResponse({ status: 403, description: 'Insufficient permissions to manage resources' })
export class GlobalFlowsController {
  private readonly logger = new Logger(GlobalFlowsController.name);

  constructor(
    private readonly flows: NamedFlowsService,
    private readonly canvasRules: ResourceFlowsService,
    private readonly flowLogs: FlowLogRecorderService,
    private readonly sse: SseInstrumentation,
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
  @ApiResponse({ status: 400, description: 'Invalid request data or unsupported node' })
  saveCanvas(
    @Param('flowId', ParseIntPipe) flowId: number,
    @Body() body: ResourceFlowSaveDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceFlowResponseDto> {
    return this.flows.saveCanvas(GLOBAL_FLOWS, flowId, body, auditActorOf(req.user));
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

  @Get(':flowId/logs')
  @ApiOperation({
    summary: 'Get global flow logs',
    description:
      'Retrieve the logs collected by the currently running recording, oldest first. Recordings are kept alive by the flow editor through the keep-alive endpoint and expire, discarding their logs, 15 minutes after the last renewal. This endpoint neither starts nor extends a recording.',
    operationId: 'getGlobalFlowLogs',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: ResourceFlowLogsResponseDto })
  async getLogs(@Param('flowId', ParseIntPipe) flowId: number): Promise<ResourceFlowLogsResponseDto> {
    await this.flows.get(GLOBAL_FLOWS, flowId);
    return this.flowLogs.getLogs(flowId);
  }

  @Get(':flowId/logs/recording')
  @ApiOperation({
    summary: 'Get global flow log recording status',
    description:
      'Retrieve whether a recording is active and when it started and expires. Recordings are kept alive by the flow editor through the keep-alive endpoint and expire 15 minutes after the last renewal. This endpoint neither starts nor extends a recording.',
    operationId: 'getGlobalFlowLogRecordingStatus',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: FlowLogRecordingDto })
  async getRecording(@Param('flowId', ParseIntPipe) flowId: number): Promise<FlowLogRecordingDto> {
    await this.flows.get(GLOBAL_FLOWS, flowId);
    return this.flowLogs.getStatus(flowId);
  }

  @Post(':flowId/logs/recording/keep-alive')
  @ApiOperation({
    summary: 'Keep global flow log recording alive',
    description:
      'Start recording logs for this global flow, or extend the running recording, to 15 minutes from now. The flow editor calls this about once a minute while someone is working in it. A renewal never shortens a recording and keeps its start time and collected logs. When no renewal arrives for 15 minutes the recording expires and all collected logs are discarded.',
    operationId: 'keepGlobalFlowLogRecordingAlive',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 201, type: FlowLogRecordingDto })
  async keepRecordingAlive(@Param('flowId', ParseIntPipe) flowId: number): Promise<FlowLogRecordingDto> {
    await this.flows.get(GLOBAL_FLOWS, flowId);
    return this.flowLogs.keepAlive(flowId);
  }

  @Sse(':flowId/logs/live')
  async streamEvents(@Param('flowId', ParseIntPipe) flowId: number): Promise<Observable<ResourceFlowLogEvent>> {
    await this.flows.get(GLOBAL_FLOWS, flowId);
    this.logger.log(`Client connected to SSE for global flow ${flowId}`);
    const subject = this.flowLogs.subjectFor(flowId);
    setTimeout(() => subject.next({ data: { keepalive: true } }), 100);
    return this.sse.wrap(
      'resource_flows',
      subject.asObservable().pipe(finalize(() => this.flowLogs.releaseSubject(flowId))),
    );
  }
}
