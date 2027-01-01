import { AuthAny, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Param, ParseIntPipe, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { UserResourceAccessDto } from './dtos/user-resource-access.dto';
import { UserResourceAccessService } from './userResourceAccess.service';

@ApiTags('Access Control')
@Controller('users/:userId/resource-access')
export class UserResourceAccessController {
  constructor(private readonly access: UserResourceAccessService) {}

  @Get()
  @AuthAny('resources.update', 'resources.access.manage')
  @ApiOperation({
    summary: 'Get what a user may use: every resource and visible group with the user’s introductions',
    operationId: 'userResourceAccessGet',
  })
  @ApiResponse({ status: 200, type: UserResourceAccessDto })
  @ApiResponse({ status: 403, description: 'Missing resources.update or resources.access.manage' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async get(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<UserResourceAccessDto> {
    return this.access.getAccess(userId, request.user);
  }
}
