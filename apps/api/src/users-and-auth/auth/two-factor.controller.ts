import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthenticatedRequest, SessionAuth } from '@attraccess/plugins-backend-sdk';
import { TwoFactorService } from './two-factor.service';
import { TwoFactorCodeDto, TwoFactorPolicyDto, TwoFactorSetupResponseDto, TwoFactorStatusDto } from './two-factor.dto';
import { RecoveryCodesDto, TwoFactorEnabledDto } from './two-factor-recovery/two-factor-recovery.dto';
import { auditOriginOf } from '../../audit/recorder/audit-event';

@ApiTags('Two-Factor Authentication')
@Controller('/auth/two-factor')
export class TwoFactorController {
  constructor(private readonly twoFactorService: TwoFactorService) {}

  @SessionAuth()
  @Get()
  @ApiOperation({ summary: 'Get 2FA status for the current user', operationId: 'getTwoFactorStatus' })
  @ApiResponse({
    status: 200,
    description: '2FA status for the current user',
    type: TwoFactorStatusDto,
  })
  async getStatus(@Req() request: AuthenticatedRequest): Promise<TwoFactorStatusDto> {
    return this.twoFactorService.getStatus(request.user);
  }

  @SessionAuth()
  @Post('setup')
  @ApiOperation({ summary: 'Start 2FA setup for the current user', operationId: 'setupTwoFactor' })
  @ApiResponse({
    status: 200,
    description: '2FA setup details (secret and otpauth URL)',
    type: TwoFactorSetupResponseDto,
  })
  async setup(@Req() request: AuthenticatedRequest): Promise<TwoFactorSetupResponseDto> {
    return this.twoFactorService.createSetup(request.user, auditOriginOf(request));
  }

  @SessionAuth()
  @Post('verify')
  @ApiOperation({ summary: 'Verify and enable 2FA for the current user', operationId: 'verifyTwoFactor' })
  @ApiResponse({
    status: 200,
    description: '2FA status after verification, with the recovery codes (shown once)',
    type: TwoFactorEnabledDto,
  })
  async verify(@Req() request: AuthenticatedRequest, @Body() body: TwoFactorCodeDto): Promise<TwoFactorEnabledDto> {
    const { recoveryCodes, recoveryCompleted } = await this.twoFactorService.enable(
      request.user,
      body.code,
      auditOriginOf(request),
    );
    return { ...(await this.twoFactorService.getStatus(request.user)), recoveryCodes, recoveryCompleted };
  }

  @SessionAuth()
  @Post('recovery-codes')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Replace all recovery codes of the current user; needs a current authenticator code',
    operationId: 'regenerateTwoFactorRecoveryCodes',
  })
  @ApiResponse({ status: 200, description: 'The new recovery codes, shown only once', type: RecoveryCodesDto })
  async regenerateRecoveryCodes(
    @Req() request: AuthenticatedRequest,
    @Body() body: TwoFactorCodeDto,
  ): Promise<RecoveryCodesDto> {
    const recoveryCodes = await this.twoFactorService.regenerateRecoveryCodes(
      request.user,
      body.code,
      auditOriginOf(request),
    );
    return { recoveryCodes };
  }

  @SessionAuth()
  @Post('disable')
  @ApiOperation({ summary: 'Disable 2FA for the current user', operationId: 'disableTwoFactor' })
  @ApiResponse({
    status: 200,
    description: '2FA has been disabled',
  })
  async disable(@Req() request: AuthenticatedRequest, @Body() body: TwoFactorCodeDto): Promise<void> {
    await this.twoFactorService.disable(request.user, body.code, auditOriginOf(request));
  }

  @SessionAuth('system.settings.manage')
  @Get('policy')
  @ApiOperation({ summary: 'Get the configured 2FA policy', operationId: 'getTwoFactorPolicy' })
  @ApiResponse({
    status: 200,
    description: 'The configured 2FA policy',
    type: TwoFactorPolicyDto,
  })
  async getPolicy(): Promise<TwoFactorPolicyDto> {
    const policy = await this.twoFactorService.getPolicy();
    return { policy };
  }

  @SessionAuth('system.settings.manage')
  @Post('policy')
  @ApiOperation({ summary: 'Set the configured 2FA policy', operationId: 'setTwoFactorPolicy' })
  @ApiResponse({
    status: 200,
    description: 'The configured 2FA policy has been updated',
    type: TwoFactorPolicyDto,
  })
  async setPolicy(@Req() request: AuthenticatedRequest, @Body() body: TwoFactorPolicyDto): Promise<TwoFactorPolicyDto> {
    await this.twoFactorService.setPolicy(body.policy, auditOriginOf(request));
    return { policy: body.policy };
  }
}
