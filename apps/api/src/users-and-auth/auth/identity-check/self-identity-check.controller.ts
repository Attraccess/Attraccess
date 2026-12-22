import { SessionAuth } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PasskeyOptionsResponseDto } from '../passkey/passkey.dto';
import type { SessionAuthenticatedRequest } from '../session-request';
import { identityCheckCallerOf } from './identity-check-caller';
import { SelfIdentityCheckOptionsDto } from './self-identity-check.dto';
import { SelfIdentityCheckService } from './self-identity-check.service';
import { PasskeyConfirmationService } from './passkey-confirmation.service';

@ApiTags('Users')
@Controller('users/me/identity-check')
export class SelfIdentityCheckController {
  constructor(
    private readonly identityCheck: SelfIdentityCheckService,
    private readonly passkeyConfirmation: PasskeyConfirmationService,
  ) {}

  @SessionAuth()
  @Get()
  @ApiOperation({
    summary: 'How the current user can prove themselves before a sensitive change of their account',
    description:
      'To use the method sso, open the login route of the provider in the browser with purpose=identity-check and a ' +
      'redirectTo address, then make the change within 10 minutes.',
    operationId: 'getIdentityCheckOptions',
  })
  @ApiResponse({ status: 200, description: 'The offered methods.', type: SelfIdentityCheckOptionsDto })
  async getOptions(@Req() request: SessionAuthenticatedRequest): Promise<SelfIdentityCheckOptionsDto> {
    const { userId, sessionId } = identityCheckCallerOf(request);
    return this.identityCheck.optionsFor(userId, sessionId);
  }

  @SessionAuth()
  @Post('passkey/options')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Start an identity check with one of the current users passkeys',
    operationId: 'getIdentityCheckPasskeyOptions',
  })
  @ApiResponse({ status: 200, description: 'The WebAuthn request options.', type: PasskeyOptionsResponseDto })
  async getPasskeyOptions(@Req() request: SessionAuthenticatedRequest): Promise<PasskeyOptionsResponseDto> {
    const { userId, sessionId, requestOrigin } = identityCheckCallerOf(request);
    const options = await this.passkeyConfirmation.createOptions(userId, sessionId, requestOrigin);
    return { options: options as unknown as Record<string, unknown> };
  }
}
