import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthenticatedRequest, SessionAuth } from '@attraccess/plugins-backend-sdk';
import { auditOriginOf } from '../../../audit/recorder/audit-event';
import { AdminRecoveryService, RECOVERY_PERMISSION } from './admin-recovery.service';
import {
  IssueRecoveryDto,
  IssueRecoveryResultDto,
  RecoveryDecisionDto,
  RecoveryOverviewDto,
} from './two-factor-recovery.dto';

/**
 * Admin recovery of a user's two-factor sign-in (ATT-1471). All routes need `users.two-factor.reset`. The one-time
 * code is in the response of the request that issues it and nowhere else.
 */
@ApiTags('Two-Factor Authentication')
@Controller('/users/:userId/two-factor')
export class AdminRecoveryController {
  constructor(private readonly recovery: AdminRecoveryService) {}

  @SessionAuth(RECOVERY_PERMISSION)
  @Get()
  @ApiOperation({
    summary: 'Two-factor sign-in status of a user, for recovery',
    operationId: 'getUserTwoFactorRecovery',
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiResponse({ status: 200, type: RecoveryOverviewDto })
  getOverview(
    @Req() request: AuthenticatedRequest,
    @Param('userId', ParseIntPipe) userId: number,
  ): Promise<RecoveryOverviewDto> {
    return this.recovery.getOverview(request.user, userId);
  }

  @SessionAuth(RECOVERY_PERMISSION)
  @Post('recovery')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Recover the two-factor sign-in of a user: issues a single-use code, or asks a second administrator for approval',
    operationId: 'recoverUserTwoFactor',
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiResponse({ status: 200, type: IssueRecoveryResultDto })
  @ApiResponse({
    status: 409,
    description:
      'TwoFactorRecoveryUserDisabled, TwoFactorRecoveryAfterPasswordReset (with blockedUntil), TwoFactorRecoveryInPersonOnly or TwoFactorRecoveryNoApprover',
  })
  startRecovery(
    @Req() request: AuthenticatedRequest,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() body: IssueRecoveryDto,
  ): Promise<IssueRecoveryResultDto> {
    return this.recovery.startRecovery(request.user, userId, body, auditOriginOf(request));
  }

  @SessionAuth(RECOVERY_PERMISSION)
  @Post('recovery/requests/:requestId/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve a pending recovery request', operationId: 'approveUserTwoFactorRecovery' })
  @ApiParam({ name: 'userId', type: Number })
  @ApiParam({ name: 'requestId', type: Number })
  async approve(
    @Req() request: AuthenticatedRequest,
    @Param('userId', ParseIntPipe) userId: number,
    @Param('requestId', ParseIntPipe) requestId: number,
    @Body() body: RecoveryDecisionDto,
  ): Promise<void> {
    await this.recovery.decide(request.user, userId, requestId, 'approved', body.note, auditOriginOf(request));
  }

  @SessionAuth(RECOVERY_PERMISSION)
  @Post('recovery/requests/:requestId/reject')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reject a pending recovery request', operationId: 'rejectUserTwoFactorRecovery' })
  @ApiParam({ name: 'userId', type: Number })
  @ApiParam({ name: 'requestId', type: Number })
  async reject(
    @Req() request: AuthenticatedRequest,
    @Param('userId', ParseIntPipe) userId: number,
    @Param('requestId', ParseIntPipe) requestId: number,
    @Body() body: RecoveryDecisionDto,
  ): Promise<void> {
    await this.recovery.decide(request.user, userId, requestId, 'rejected', body.note, auditOriginOf(request));
  }

  @SessionAuth(RECOVERY_PERMISSION)
  @Post('recovery/requests/:requestId/issue')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Issue the code of an approved recovery request (only the requesting administrator)',
    operationId: 'issueApprovedUserTwoFactorRecovery',
  })
  @ApiParam({ name: 'userId', type: Number })
  @ApiParam({ name: 'requestId', type: Number })
  @ApiResponse({ status: 200, type: IssueRecoveryResultDto })
  issueApproved(
    @Req() request: AuthenticatedRequest,
    @Param('userId', ParseIntPipe) userId: number,
    @Param('requestId', ParseIntPipe) requestId: number,
  ): Promise<IssueRecoveryResultDto> {
    return this.recovery.issueApproved(request.user, userId, requestId, auditOriginOf(request));
  }
}
