import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthenticatedRequest, SessionAuth } from '@attraccess/plugins-backend-sdk';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { PasskeyService } from './passkey.service';
import {
  PasskeyOptionsResponseDto,
  PasskeyResponseDto,
  PasskeySessionDto,
  RenamePasskeyDto,
  VerifyPasskeyRegistrationDto,
  toPasskeyResponse,
} from './passkey.dto';
import { SessionService } from '../session.service';
import type { SessionAuthenticatedRequest } from '../session-request';
import { identityCheckCallerOf } from '../identity-check/identity-check-caller';
import { SelfIdentityCheckBodyDto } from '../identity-check/self-identity-check.dto';
import { SelfIdentityCheckService } from '../identity-check/self-identity-check.service';
import { requestOrigin } from './request-origin';
import { RetryAfterInterceptor } from '../../rate-limiting/retry-after.interceptor';
import { CreateSessionResponse } from '../auth.types';
import { toUserDto } from '../../users/dtos/user.dto';
import { CookieConfigService } from '../../../common/services/cookie-config.service';
import { resolveIp, setRetryAfter } from '../../rate-limiting/login.rate-limit.guard';
import { auditOriginOf } from '../../../audit/recorder/audit-event';

@ApiTags('Passkeys')
@Controller('/auth')
export class PasskeyController {
  constructor(
    private readonly passkeyService: PasskeyService,
    private readonly sessionService: SessionService,
    private readonly cookieConfigService: CookieConfigService,
    private readonly identityCheck: SelfIdentityCheckService,
  ) {}

  @SessionAuth()
  @Get('/passkey')
  @ApiOperation({ summary: 'List the passkeys of the current user', operationId: 'listPasskeys' })
  @ApiOkResponse({ description: 'The passkeys of the current user', type: [PasskeyResponseDto] })
  async list(@Req() request: AuthenticatedRequest): Promise<PasskeyResponseDto[]> {
    return (await this.passkeyService.listForUser(request.user.id)).map(toPasskeyResponse);
  }

  @SessionAuth()
  @Post('/passkey/register/options')
  @UseInterceptors(RetryAfterInterceptor)
  @ApiOperation({
    summary: 'Start registering a new passkey; needs an identity check',
    operationId: 'getPasskeyRegistrationOptions',
  })
  @ApiResponse({ status: 403, description: 'The identity check is missing or failed' })
  @ApiResponse({ status: 409, description: 'NoLocalPassword: the account has no sign-in method, set a password first' })
  @ApiResponse({ status: 423, description: 'AccountLocked: too many failed identity checks' })
  @ApiOkResponse({ description: 'The WebAuthn credential creation options', type: PasskeyOptionsResponseDto })
  async registrationOptions(
    @Req() request: SessionAuthenticatedRequest,
    @Body() body?: SelfIdentityCheckBodyDto,
  ): Promise<PasskeyOptionsResponseDto> {
    // The registration challenge is bound to the user, so finishing the registration needs no second check.
    await this.identityCheck.assertConfirmed(identityCheckCallerOf(request), body?.identityCheck);
    const options = await this.passkeyService.createRegistrationOptions(request.user, requestOrigin(request));
    return { options: options as unknown as Record<string, unknown> };
  }

  @SessionAuth()
  @Post('/passkey/register/verify')
  @ApiOperation({ summary: 'Finish registering a new passkey', operationId: 'verifyPasskeyRegistration' })
  @ApiOkResponse({ description: 'The newly registered passkey', type: PasskeyResponseDto })
  @ApiResponse({ status: 400, description: 'The registration could not be verified' })
  async verifyRegistration(
    @Req() request: AuthenticatedRequest,
    @Body() body: VerifyPasskeyRegistrationDto,
  ): Promise<PasskeyResponseDto> {
    return toPasskeyResponse(
      await this.passkeyService.verifyRegistration(
        request.user,
        body.response as unknown as RegistrationResponseJSON,
        body.name,
        requestOrigin(request),
        auditOriginOf(request),
      ),
    );
  }

  @SessionAuth()
  @Patch('/passkey/:id')
  @ApiOperation({ summary: 'Rename one of the current users passkeys', operationId: 'renamePasskey' })
  @ApiOkResponse({ description: 'The renamed passkey', type: PasskeyResponseDto })
  async rename(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: RenamePasskeyDto,
  ): Promise<PasskeyResponseDto> {
    return toPasskeyResponse(await this.passkeyService.rename(request.user.id, id, body.name, auditOriginOf(request)));
  }

  @SessionAuth()
  @Delete('/passkey/:id')
  @ApiOperation({ summary: 'Delete one of the current users passkeys', operationId: 'deletePasskey' })
  @ApiOkResponse({ description: 'The passkey has been deleted' })
  async delete(@Req() request: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.passkeyService.delete(request.user.id, id, auditOriginOf(request));
  }

  @Post('/passkey/authenticate/options')
  @ApiOperation({ summary: 'Start signing in with a passkey', operationId: 'getPasskeyAuthenticationOptions' })
  @ApiOkResponse({ description: 'The WebAuthn credential request options', type: PasskeyOptionsResponseDto })
  async authenticationOptions(@Req() request: Request): Promise<PasskeyOptionsResponseDto> {
    await this.assertNotThrottled(request);
    const options = await this.passkeyService.createAuthenticationOptions(requestOrigin(request));
    return { options: options as unknown as Record<string, unknown> };
  }

  @Post('/session/passkey')
  @ApiOperation({ summary: 'Create a new session using a passkey', operationId: 'createSessionWithPasskey' })
  @ApiOkResponse({ description: 'The session has been created', type: CreateSessionResponse })
  @ApiResponse({ status: 401, description: 'Unauthorized - the passkey could not be verified' })
  @ApiResponse({ status: 403, description: 'After a verified passkey: UserDisabledException (account disabled)' })
  async createSession(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body: PasskeySessionDto,
  ): Promise<CreateSessionResponse> {
    await this.assertNotThrottled(request);
    const ip = resolveIp(request);

    const user = await this.passkeyService.signIn(
      body.response as unknown as AuthenticationResponseJSON,
      requestOrigin(request),
      ip,
    );

    // A passkey proves possession of the authenticator (and usually a biometric/PIN on top of it),
    // so it stands on its own and does not additionally prompt for the TOTP code.
    const sessionToken = await this.sessionService.createSession(user, {
      userAgent: request.headers['user-agent'],
      ipAddress: ip,
    });

    if (body.tokenLocation === 'cookie') {
      await this.cookieConfigService.setAuthCookie(response, sessionToken);
      return { user: toUserDto(user), authToken: '' };
    }

    return { user: toUserDto(user), authToken: sessionToken };
  }

  private async assertNotThrottled(request: Request): Promise<void> {
    try {
      await this.passkeyService.assertIpAllowed(resolveIp(request));
    } catch (error) {
      setRetryAfter(request.res as Response, error);
      throw error;
    }
  }
}
