import { Auth } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Logger, Param, ParseIntPipe, Post, Query, Sse, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { concatMap, filter, finalize } from 'rxjs/operators';
import { SseInstrumentation } from '../../metrics/instrumentation/sse/sse.helper';
import { FlowLogRecordingDto, ResourceFlowLogsResponseDto } from './dto/index';
import { FlowLogRecorderService } from './logs/flow-log-recorder.service';
import { flowNamesOf, parseFlowIdFilter, shapeLogEvent, withFlowName } from './logs/flow-log-query';
import { GlobalFlowExistsGuard } from './global-flow-exists.guard';
import { GLOBAL_FLOWS, NamedFlowsService } from './named-flows.service';

const GLOBAL = { resourceId: null } as const;
const FLOW_ID_QUERY = {
  name: 'flowId',
  required: false,
  type: Number,
  isArray: true,
  description: 'Only the logs of these global flows. Without it, the logs of all global flows.',
} as const;

/**
 * The logs of all global flows, which share one recording. `flows/:flowId/logs...` stay as the same routes narrowed to
 * one flow, for clients written before flows shared a log viewer. Declared before the flow routes so `logs` is not read
 * as a flow id.
 */
@ApiTags('Global Flows')
@Controller('flows')
@Auth('resources.update')
@ApiResponse({ status: 403, description: 'Insufficient permissions to manage resources' })
export class GlobalFlowLogsController {
  private readonly logger = new Logger(GlobalFlowLogsController.name);

  constructor(
    private readonly flows: NamedFlowsService,
    private readonly flowLogs: FlowLogRecorderService,
    private readonly sse: SseInstrumentation,
  ) {}

  private async logs(flowIds: number[] | undefined): Promise<ResourceFlowLogsResponseDto> {
    const names = await flowNamesOf(this.flows, GLOBAL_FLOWS, flowIds);
    const { recording, logs } = this.flowLogs.getLogs(GLOBAL, flowIds);
    return { recording, logs: logs.map((log) => withFlowName(log, names)) };
  }

  private async stream(flowIds: number[] | undefined): Promise<Observable<{ data: unknown }>> {
    let names = await flowNamesOf(this.flows, GLOBAL_FLOWS, flowIds);
    const subject = this.flowLogs.subjectFor(GLOBAL);
    setTimeout(() => subject.next({ data: { keepalive: true } }), 100);
    return this.sse.wrap(
      'resource_flows',
      subject.asObservable().pipe(
        concatMap(async (event) => {
          // A flow created or renamed since the stream opened: read the names again.
          if (!('keepalive' in event.data) && !names.has(event.data.flowId)) {
            names = await flowNamesOf(this.flows, GLOBAL_FLOWS, undefined).catch(() => names);
          }
          return shapeLogEvent(event, flowIds, names);
        }),
        filter((event): event is NonNullable<typeof event> => event !== null),
        finalize(() => this.flowLogs.releaseSubject(GLOBAL)),
      ),
    );
  }

  @Get('logs')
  @ApiOperation({
    summary: 'Get the logs of the global flows',
    description:
      'Retrieve the logs collected by the currently running recording, oldest first, each naming its flow. Recordings are kept alive by the flow editor through the keep-alive endpoint and expire, discarding their logs, 15 minutes after the last renewal. This endpoint neither starts nor extends a recording.',
    operationId: 'getGlobalFlowsLogs',
  })
  @ApiQuery(FLOW_ID_QUERY)
  @ApiResponse({ status: 200, type: ResourceFlowLogsResponseDto })
  getAllLogs(@Query('flowId') flowIds?: string | string[]): Promise<ResourceFlowLogsResponseDto> {
    return this.logs(parseFlowIdFilter(flowIds));
  }

  @Get('logs/recording')
  @ApiOperation({
    summary: 'Get the log recording status of the global flows',
    description: 'Whether a recording is active and when it started and expires. Neither starts nor extends it.',
    operationId: 'getGlobalFlowsLogRecordingStatus',
  })
  @ApiResponse({ status: 200, type: FlowLogRecordingDto })
  getAllRecording(): FlowLogRecordingDto {
    return this.flowLogs.getStatus(GLOBAL);
  }

  @Post('logs/recording/keep-alive')
  @ApiOperation({
    summary: 'Keep the log recording of the global flows alive',
    description:
      'Start recording the logs of all global flows, or extend the running recording, to 15 minutes from now. The flow editor calls this about once a minute while someone is working in it. When no renewal arrives for 15 minutes the recording expires and all collected logs are discarded.',
    operationId: 'keepGlobalFlowsLogRecordingAlive',
  })
  @ApiResponse({ status: 201, type: FlowLogRecordingDto })
  keepAllRecordingAlive(): FlowLogRecordingDto {
    return this.flowLogs.keepAlive(GLOBAL);
  }

  @Sse('logs/live')
  @UseGuards(GlobalFlowExistsGuard)
  @ApiQuery(FLOW_ID_QUERY)
  async streamAll(@Query('flowId') flowIds?: string | string[]): Promise<Observable<{ data: unknown }>> {
    this.logger.log('Client connected to the log stream of the global flows');
    return this.stream(parseFlowIdFilter(flowIds));
  }

  @Get(':flowId/logs')
  @ApiOperation({
    summary: 'Get global flow logs',
    description:
      'The logs of one global flow: the same as the logs endpoint of all global flows, narrowed to this flow.',
    operationId: 'getGlobalFlowLogs',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: ResourceFlowLogsResponseDto })
  async getLogs(@Param('flowId', ParseIntPipe) flowId: number): Promise<ResourceFlowLogsResponseDto> {
    return this.logs([flowId]);
  }

  @Get(':flowId/logs/recording')
  @ApiOperation({
    summary: 'Get global flow log recording status',
    description: 'The recording status of the global flows, after checking that this flow exists.',
    operationId: 'getGlobalFlowLogRecordingStatus',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: FlowLogRecordingDto })
  async getRecording(@Param('flowId', ParseIntPipe) flowId: number): Promise<FlowLogRecordingDto> {
    await this.flows.get(GLOBAL_FLOWS, flowId);
    return this.flowLogs.getStatus(GLOBAL);
  }

  @Post(':flowId/logs/recording/keep-alive')
  @ApiOperation({
    summary: 'Keep global flow log recording alive',
    description: 'Starts or extends the recording of all global flows, after checking that this flow exists.',
    operationId: 'keepGlobalFlowLogRecordingAlive',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 201, type: FlowLogRecordingDto })
  async keepRecordingAlive(@Param('flowId', ParseIntPipe) flowId: number): Promise<FlowLogRecordingDto> {
    await this.flows.get(GLOBAL_FLOWS, flowId);
    return this.flowLogs.keepAlive(GLOBAL);
  }

  @Sse(':flowId/logs/live')
  @UseGuards(GlobalFlowExistsGuard)
  async streamEvents(@Param('flowId', ParseIntPipe) flowId: number): Promise<Observable<{ data: unknown }>> {
    return this.stream([flowId]);
  }
}
