import { AuthAny, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Param, ParseIntPipe, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { toUserIntroductionDto, UserIntroductionDto } from './dtos/user-introduction.dto';
import { UserResourceAccessService } from './userResourceAccess.service';

/**
 * The introductions of one user across all resources and groups. For the managers who may read every access list
 * anyway; introducers read the lists of their own resources and groups.
 */
@ApiTags('Access Control')
@Controller('users/:userId/introductions')
export class UserIntroductionsController {
  constructor(private readonly access: UserResourceAccessService) {}

  @Get()
  @AuthAny('resources.update', 'resources.access.manage')
  @ApiOperation({
    summary: 'Get all introductions of a user, to resources and to the resource groups the caller may see',
    operationId: 'userIntroductionsGetMany',
  })
  @ApiResponse({ status: 200, type: [UserIntroductionDto] })
  @ApiResponse({ status: 403, description: 'Missing resources.update or resources.access.manage' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async getMany(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<UserIntroductionDto[]> {
    return (await this.access.getIntroductions(userId, request.user)).map(toUserIntroductionDto);
  }
}
