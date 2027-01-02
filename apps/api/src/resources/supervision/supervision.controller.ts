import { Response } from 'express';
import { Body, Controller, Get, Param, ParseIntPipe, Post, Req, Res, Sse, Optional } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { NetworkRestrictedAction } from '@attraccess/application-models';
import { ReleaseDecisionService } from '../release-decisions/release-decision.service';
import { NetworkRestrictionService } from '../../network-restriction/network-restriction.service';
import { SseInstrumentation } from '../../metrics/instrumentation/sse/sse.helper';
import { ResourceUsageResponseDto } from '../usage/dtos/resource-usage-response.dto';
import { usageSessionResponseFor, type UsageSessionResponse } from '../usage/dtos/usage-session-response';
import { SupervisionService } from './supervision.service';
import { ResourceUsageService } from '../usage/sessions/resource-usage.service';
import { SupervisionLiveService } from './supervision-live.service';
import { RequestSupervisedSessionDto } from './dtos/requestSupervisedSession.dto';
import { SupervisionRequestDto } from './dtos/supervisionRequest.dto';
import { SupervisionDecisionResponseDto } from './dtos/supervisionDecision.response.dto';
import { SupervisionLiveEventDto } from './dtos/supervisionLiveEvent.dto';
import { ResourceListVisible } from '../visibility/resource-list-visible.interceptor';

@ApiTags('Resources')
@ResourceListVisible()
@Controller('resources')
export class SupervisionController {
  constructor(
    private readonly supervisionService: SupervisionService,
    private readonly supervisionLive: SupervisionLiveService,
    private readonly sse: SseInstrumentation,
    private readonly networkRestriction: NetworkRestrictionService,
    private readonly resourceUsageService: ResourceUsageService,
    @Optional() private readonly decisions?: ReleaseDecisionService,
  ) {}

  @Post(':resourceId/usage/supervision/request')
  @Auth()
  @ApiOperation({
    summary: 'Request a supervised usage session and wait (up to 30s) for supervisor approval',
    operationId: 'resourceUsageRequestSupervisedSession',
  })
  @ApiResponse({
    status: 201,
    description: 'The supervisor approved within 30 seconds and the supervised session started.',
    type: ResourceUsageResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Bad Request - resource does not allow supervision or self-supervision' })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({ status: 403, description: 'The selected supervisor is not authorized, or the request was rejected.' })
  @ApiResponse({ status: 404, description: 'Resource or supervisor not found.' })
  @ApiResponse({ status: 408, description: 'The supervisor did not respond within 30 seconds.' })
  async requestSupervisedSession(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Body() dto: RequestSupervisedSessionDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<UsageSessionResponse> {
    let start: RequestSupervisedSessionDto;
    try {
      await this.networkRestriction.assertAllowed(req, NetworkRestrictedAction.SupervisionRequest, resourceId);
      // First, so that the answer does not tell whether a machine without supervision is in use.
      if (dto.forceTakeOver) await this.resourceUsageService.assertSupportsSupervision(resourceId);
      start = await this.resourceUsageService.resolveStartRequest(resourceId, dto);
      // The approved request starts the session with this payload, so a takeover in it is judged as a takeover too.
      if (start.forceTakeOver) {
        await this.networkRestriction.assertAllowed(req, NetworkRestrictedAction.UsageTakeover, resourceId);
      }
    } catch (error) {
      await this.decisions?.refused({ resourceId, userId: req.user.id, origin: 'supervision' }, error);
      throw error;
    }
    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on('close', onClose);
    try {
      return usageSessionResponseFor(req.user)(
        await this.supervisionService.requestSupervisedSession(resourceId, req.user, start, controller.signal),
      );
    } finally {
      res.off('close', onClose);
    }
  }

  @Get('supervision/requests')
  @Auth()
  @ApiOperation({
    summary: 'List supervision requests awaiting the authenticated supervisor',
    operationId: 'supervisionListPendingRequests',
  })
  @ApiResponse({ status: 200, description: 'The pending supervision requests.', type: [SupervisionRequestDto] })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  listPendingRequests(@Req() req: AuthenticatedRequest): Promise<SupervisionRequestDto[]> {
    return this.supervisionService.listPendingForSupervisor(req.user.id);
  }

  @Sse('supervision/requests/live')
  @Auth()
  @ApiOperation({
    summary: 'Subscribe to live supervision requests for the authenticated supervisor',
    operationId: 'supervisionLive',
  })
  streamRequests(@Req() req: AuthenticatedRequest): Observable<{ data: SupervisionLiveEventDto }> {
    const { id: userId } = req.user;
    const subject = this.supervisionLive.getSupervisorSubject(userId);
    return this.sse.wrap(
      'supervision',
      subject.asObservable().pipe(finalize(() => this.supervisionLive.deleteSubjectIfUnobserved(userId))),
    );
  }

  @Post('supervision/requests/:requestId/approve')
  @Auth()
  @ApiOperation({
    summary: 'Approve a pending supervised session request',
    operationId: 'supervisionApproveRequest',
  })
  @ApiResponse({ status: 201, description: 'The supervised session started.', type: ResourceUsageResponseDto })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({ status: 403, description: 'You are not the requested supervisor for this session.' })
  @ApiResponse({ status: 404, description: 'The request was not found or has already expired.' })
  async approveRequest(
    @Param('requestId') requestId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<UsageSessionResponse> {
    await this.networkRestriction.assertAllowed(
      req,
      NetworkRestrictedAction.SupervisionApprove,
      await this.supervisionService.pendingResourceId(requestId),
    );
    return usageSessionResponseFor(req.user)(
      await this.supervisionService.approve(
        requestId,
        req.user,
        req.user.authenticationMethod ?? 'session',
        req.user.apiTokenId,
      ),
    );
  }

  @Post('supervision/requests/:requestId/reject')
  @Auth()
  @ApiOperation({
    summary: 'Reject a pending supervised session request',
    operationId: 'supervisionRejectRequest',
  })
  @ApiResponse({ status: 201, description: 'The request was rejected.', type: SupervisionDecisionResponseDto })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({ status: 403, description: 'You are not the requested supervisor for this session.' })
  @ApiResponse({ status: 404, description: 'The request was not found or has already expired.' })
  rejectRequest(
    @Param('requestId') requestId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<SupervisionDecisionResponseDto> {
    return this.supervisionService.reject(
      requestId,
      req.user,
      req.user.authenticationMethod ?? 'session',
      req.user.apiTokenId,
    );
  }
}
