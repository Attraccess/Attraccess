import { Auth } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Logger, Param, ParseIntPipe, Post, Query, Sse, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { concatMap, filter, finalize } from 'rxjs/operators';
import { SseInstrumentation } from '../../metrics/instrumentation/sse/sse.helper';
import { ResourceListVisible } from '../visibility/resource-list-visible.interceptor';
import { FlowLogRecordingDto, ResourceFlowLogsResponseDto } from './dto/index';
import { FlowLogRecorderService } from './logs/flow-log-recorder.service';
import { flowNamesOf, parseFlowIdFilter, shapeLogEvent, withFlowName } from './logs/flow-log-query';
import { ResourceFlowExistsGuard } from './resource-flow-exists.guard';
import { flowsOfResource, NamedFlowsService } from './named-flows.service';

const FLOW_ID_QUERY = {
  name: 'flowId',
  required: false,
  type: Number,
  isArray: true,
  description: 'Only the logs of these flows of the resource. Without it, the logs of all its flows.',
} as const;

/**
 * The logs of all flows of one resource. They share one recording, so a run that continues from one flow into another
 * stays in one log; `flowId` narrows what is returned. Declared before the flow routes so `logs` is not read as a flow id.
 */
@ApiTags('Resource Flows')
@ResourceListVisible()
@Controller('resources/:resourceId/flows/logs')
@Auth('resources.update')
@ApiParam({ name: 'resourceId', type: 'integer' })
@ApiResponse({ status: 403, description: 'Insufficient permissions to manage resources' })
@ApiResponse({ status: 404, description: 'Resource or flow not found' })
export class ResourceFlowLogsController {
  private readonly logger = new Logger(ResourceFlowLogsController.name);

  constructor(
    private readonly flows: NamedFlowsService,
    private readonly flowLogs: FlowLogRecorderService,
    private readonly sse: SseInstrumentation,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Get the logs of the flows of a resource',
    description:
      'Retrieve the logs collected by the currently running recording, oldest first, each naming its flow. Flow logs are never persisted: the flow editor keeps a recording alive through the keep-alive endpoint while someone works in it, and the recording expires, discarding its logs, 15 minutes after the last renewal. This endpoint neither starts nor extends a recording.',
    operationId: 'getResourceFlowLogs',
  })
  @ApiQuery(FLOW_ID_QUERY)
  @ApiResponse({ status: 200, type: ResourceFlowLogsResponseDto })
  async getLogs(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Query('flowId') rawFlowIds?: string | string[],
  ): Promise<ResourceFlowLogsResponseDto> {
    const flowIds = parseFlowIdFilter(rawFlowIds);
    const names = await flowNamesOf(this.flows, flowsOfResource(resourceId), flowIds);
    const { recording, logs } = this.flowLogs.getLogs({ resourceId }, flowIds);
    return { recording, logs: logs.map((log) => withFlowName(log, names)) };
  }

  @Get('recording')
  @ApiOperation({
    summary: 'Get the log recording status of a resource',
    description:
      'Retrieve only whether a recording is currently active and when it started and expires. Cheap enough to poll: unlike the logs endpoint it never returns the collected entries, and it neither starts nor extends a recording.',
    operationId: 'getFlowLogRecordingStatus',
  })
  @ApiResponse({ status: 200, type: FlowLogRecordingDto })
  async getRecording(@Param('resourceId', ParseIntPipe) resourceId: number): Promise<FlowLogRecordingDto> {
    await this.flows.list(flowsOfResource(resourceId));
    return this.flowLogs.getStatus({ resourceId });
  }

  @Post('recording/keep-alive')
  @ApiOperation({
    summary: 'Keep the log recording of a resource alive',
    description:
      'Start recording the logs of all flows of this resource, or extend the running recording, to 15 minutes from now. The flow editor calls this about once a minute while someone is working in it. A renewal never shortens a recording and keeps its start time and collected logs. When no renewal arrives for 15 minutes the recording expires and all collected logs are discarded.',
    operationId: 'keepFlowLogRecordingAlive',
  })
  @ApiResponse({ status: 201, type: FlowLogRecordingDto })
  async keepRecordingAlive(@Param('resourceId', ParseIntPipe) resourceId: number): Promise<FlowLogRecordingDto> {
    await this.flows.list(flowsOfResource(resourceId));
    return this.flowLogs.keepAlive({ resourceId });
  }

  @Sse('live')
  @UseGuards(ResourceFlowExistsGuard)
  @ApiQuery(FLOW_ID_QUERY)
  streamEvents(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Query('flowId') rawFlowIds?: string | string[],
  ): Observable<{ data: unknown }> {
    this.logger.log(`Client connected to the log stream of resource ${resourceId}`);
    const flowIds = parseFlowIdFilter(rawFlowIds);
    const owner = flowsOfResource(resourceId);
    let names = new Map<number, string>();
    const subject = this.flowLogs.subjectFor({ resourceId });
    setTimeout(() => subject.next({ data: { keepalive: true } }), 100);
    return this.sse.wrap(
      'resource_flows',
      subject.asObservable().pipe(
        concatMap(async (event) => {
          // A flow created or renamed since the stream opened: read the names again.
          if (!('keepalive' in event.data) && !names.has(event.data.flowId)) {
            names = await flowNamesOf(this.flows, owner, undefined).catch(() => names);
          }
          return shapeLogEvent(event, flowIds, names);
        }),
        filter((event): event is NonNullable<typeof event> => event !== null),
        finalize(() => this.flowLogs.releaseSubject({ resourceId })),
      ),
    );
  }
}
