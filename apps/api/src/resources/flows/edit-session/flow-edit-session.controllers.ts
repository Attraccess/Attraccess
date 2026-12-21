import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ResourceListVisible } from '../../visibility/resource-list-visible.interceptor';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';
import { FlowEditSessionDto, StartFlowTestDto } from '../dto/flow-edit-session.dto';
import { flowsOfResource, GLOBAL_FLOWS } from '../named-flows.service';
import { FlowEditSessionService } from './flow-edit-session.service';

const EDIT_MODE_DESCRIPTION =
  'While someone edits a flow it is paused for everyone: its saved version reacts to no event, and events in that time ' +
  'are dropped. This call starts edit mode (or extends the own lease); the editor then renews the lease about every ' +
  '15 s with POST edit-session/renew. Without renewals the flow runs again about 90 s after the last one. Saving the ' +
  'canvas or leaving ends it at once. 409 FLOW_EDITED_BY_OTHER when someone else edits the flow; there is no take-over.';

const RENEW_DESCRIPTION =
  "The editor's heartbeat: extends the caller's active edit lease by leaseMs, but never starts edit mode. 409 " +
  'FLOW_NOT_IN_EDIT_MODE when the lease was ended (Save, Stop editing), ran out before this renewal (its test ends ' +
  'with it), or someone else holds the flow, so a late heartbeat cannot pause the flow again.';

const TEST_DESCRIPTION =
  'Tests the unsaved canvas for real: the next matching trigger event (within 10 minutes) runs it once, with every ' +
  'effect, like a saved flow. With targetNodeId only the nodes on the way from a trigger to that node run, and the run ' +
  'stops before it ("Load input data"). The run is logged with testRunId. Needs edit mode (409 FLOW_NOT_IN_EDIT_MODE).';

/** Edit mode and tests of a resource's flow. */
@ApiTags('Resource Flows')
@ResourceListVisible()
@Controller('resources/:resourceId/flows/:flowId/edit-session')
@Auth('resources.update')
@ApiParam({ name: 'resourceId', type: 'integer' })
@ApiParam({ name: 'flowId', type: 'integer' })
@ApiResponse({ status: 403, description: 'Insufficient permissions to manage resources' })
@ApiResponse({ status: 404, description: 'Resource or flow not found' })
export class ResourceFlowEditSessionController {
  constructor(private readonly sessions: FlowEditSessionService) {}

  @Get()
  @ApiOperation({ summary: 'Who edits a resource flow', operationId: 'getResourceFlowEditSession' })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  status(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<FlowEditSessionDto> {
    return this.sessions.status(flowsOfResource(resourceId), flowId, req.user.id);
  }

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Enter or renew edit mode of a resource flow',
    description: EDIT_MODE_DESCRIPTION,
    operationId: 'enterResourceFlowEditSession',
  })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  @ApiResponse({ status: 409, description: 'Someone else edits the flow' })
  enter(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<FlowEditSessionDto> {
    return this.sessions.enter(flowsOfResource(resourceId), flowId, req.user);
  }

  @Post('renew')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Renew the edit lease of a resource flow',
    description: RENEW_DESCRIPTION,
    operationId: 'renewResourceFlowEditSession',
  })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  @ApiResponse({ status: 409, description: 'The caller holds no edit lease of the flow (any more)' })
  renew(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<FlowEditSessionDto> {
    return this.sessions.renew(flowsOfResource(resourceId), flowId, req.user.id);
  }

  @Delete()
  @ApiOperation({ summary: 'Leave edit mode of a resource flow', operationId: 'leaveResourceFlowEditSession' })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  leave(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<FlowEditSessionDto> {
    return this.sessions.leave(flowsOfResource(resourceId), flowId, req.user.id);
  }

  @Post('test')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Test the unsaved canvas of a resource flow',
    description: TEST_DESCRIPTION,
    operationId: 'startResourceFlowTest',
  })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  @ApiResponse({ status: 400, description: 'The canvas cannot run, or nothing leads to the target node' })
  @ApiResponse({ status: 409, description: 'Not in edit mode, or someone else edits the flow' })
  startTest(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Body() body: StartFlowTestDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<FlowEditSessionDto> {
    return this.sessions.startTest(flowsOfResource(resourceId), flowId, req.user, body, async () => false);
  }

  @Delete('test')
  @ApiOperation({ summary: 'End the test of a resource flow', operationId: 'cancelResourceFlowTest' })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  cancelTest(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<FlowEditSessionDto> {
    return this.sessions.cancelTest(flowsOfResource(resourceId), flowId, req.user.id);
  }
}

/** Edit mode and tests of a global flow. */
@ApiTags('Global Flows')
@Controller('flows/:flowId/edit-session')
@Auth('resources.update')
@ApiParam({ name: 'flowId', type: 'integer' })
@ApiResponse({ status: 403, description: 'Insufficient permissions to manage resources' })
@ApiResponse({ status: 404, description: 'Flow not found' })
export class GlobalFlowEditSessionController {
  constructor(
    private readonly sessions: FlowEditSessionService,
    private readonly visibility: ResourceListVisibilityService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Who edits a global flow', operationId: 'getGlobalFlowEditSession' })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  status(@Param('flowId', ParseIntPipe) flowId: number, @Req() req: AuthenticatedRequest) {
    return this.sessions.status(GLOBAL_FLOWS, flowId, req.user.id);
  }

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Enter or renew edit mode of a global flow',
    description: EDIT_MODE_DESCRIPTION,
    operationId: 'enterGlobalFlowEditSession',
  })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  @ApiResponse({ status: 409, description: 'Someone else edits the flow' })
  enter(@Param('flowId', ParseIntPipe) flowId: number, @Req() req: AuthenticatedRequest) {
    return this.sessions.enter(GLOBAL_FLOWS, flowId, req.user);
  }

  @Post('renew')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Renew the edit lease of a global flow',
    description: RENEW_DESCRIPTION,
    operationId: 'renewGlobalFlowEditSession',
  })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  @ApiResponse({ status: 409, description: 'The caller holds no edit lease of the flow (any more)' })
  renew(@Param('flowId', ParseIntPipe) flowId: number, @Req() req: AuthenticatedRequest) {
    return this.sessions.renew(GLOBAL_FLOWS, flowId, req.user.id);
  }

  @Delete()
  @ApiOperation({ summary: 'Leave edit mode of a global flow', operationId: 'leaveGlobalFlowEditSession' })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  leave(@Param('flowId', ParseIntPipe) flowId: number, @Req() req: AuthenticatedRequest) {
    return this.sessions.leave(GLOBAL_FLOWS, flowId, req.user.id);
  }

  @Post('test')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Test the unsaved canvas of a global flow',
    description: TEST_DESCRIPTION,
    operationId: 'startGlobalFlowTest',
  })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  @ApiResponse({ status: 400, description: 'The canvas cannot run, or nothing leads to the target node' })
  @ApiResponse({ status: 409, description: 'Not in edit mode, or someone else edits the flow' })
  startTest(
    @Param('flowId', ParseIntPipe) flowId: number,
    @Body() body: StartFlowTestDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.sessions.startTest(GLOBAL_FLOWS, flowId, req.user, body, (resourceId) =>
      this.visibility.canSee(req.user, resourceId),
    );
  }

  @Delete('test')
  @ApiOperation({ summary: 'End the test of a global flow', operationId: 'cancelGlobalFlowTest' })
  @ApiResponse({ status: 200, type: FlowEditSessionDto })
  cancelTest(@Param('flowId', ParseIntPipe) flowId: number, @Req() req: AuthenticatedRequest) {
    return this.sessions.cancelTest(GLOBAL_FLOWS, flowId, req.user.id);
  }
}
