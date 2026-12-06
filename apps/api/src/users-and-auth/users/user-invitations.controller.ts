import { Body, Controller, ForbiddenException, Post, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { AuthRateLimitInterceptor } from '../rate-limiting/auth-rate-limit.interceptor';
import { InviteUserDto } from './dtos/inviteUser.dto';
import { CsvInviteConfigDto, CsvInviteErrorResponseDto, CsvInviteUploadDto } from './dtos/csvInvite.dto';
import { FileUpload } from '../../common/types/file-upload.types';
import { UserInvitationService } from './user-invitation.service';
import { UserDto, toUserAccountDto } from './dtos/user.dto';
import { LICENSE_REFUSAL_RESPONSE_DESCRIPTION } from '../../license/license-refused.exception';

@ApiTags('Users')
@Controller('users')
@UseInterceptors(AuthRateLimitInterceptor)
export class UserInvitationsController {
  constructor(private readonly invitationService: UserInvitationService) {}

  @Post('/invite')
  @ApiOperation({ summary: 'Invite a new user', operationId: 'inviteUser' })
  @ApiResponse({
    status: 200,
    description: 'The user has been successfully invited.',
    type: UserDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid input data.',
  })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - missing users.create permission, or the license does not allow another user. ' +
      LICENSE_REFUSAL_RESPONSE_DESCRIPTION +
      '.',
  })
  @Auth('users.create')
  async inviteUser(@Req() request: AuthenticatedRequest, @Body() body: InviteUserDto): Promise<UserDto> {
    return toUserAccountDto(await this.invitationService.inviteUser(body, request.user.locale));
  }

  @Post('/invite-csv')
  @Auth('users.create')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Invite multiple users from a CSV file', operationId: 'inviteUsersFromCsv' })
  @ApiBody({ type: CsvInviteUploadDto })
  @ApiResponse({
    status: 200,
    description: 'Users have been successfully invited.',
    type: UserDto,
    isArray: true,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid CSV or input data.',
    type: CsvInviteErrorResponseDto,
  })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - missing users.create permission; a role column without users.roles.manage; a role whose permissions exceed your own; or the license does not allow the invited users. ' +
      LICENSE_REFUSAL_RESPONSE_DESCRIPTION +
      '.',
  })
  async inviteUsersFromCsv(
    @Req() request: AuthenticatedRequest,
    @UploadedFile() file: FileUpload | undefined,
    @Body('config') rawConfig: string | CsvInviteConfigDto,
  ): Promise<UserDto[]> {
    let hasRoleKeyColumn = false;
    try {
      const configObj = typeof rawConfig === 'string' ? JSON.parse(rawConfig) : rawConfig;
      hasRoleKeyColumn = !!configObj?.roleKeyColumn;
    } catch {
      // invalid JSON — service will reject it with 400
    }

    if (hasRoleKeyColumn && !request.user.effectivePermissions?.has('users.roles.manage')) {
      throw new ForbiddenException('users.roles.manage is required to assign roles via CSV import');
    }

    const invited = await this.invitationService.inviteUsersFromCsv(file, rawConfig, request.user.locale, request.user);
    return invited.map(toUserAccountDto);
  }
}
