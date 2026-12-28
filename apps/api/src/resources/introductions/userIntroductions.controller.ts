import { AuthAny } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { toUserIntroductionDto, UserIntroductionDto } from './dtos/user-introduction.dto';
import { ResourceIntroductionsService } from './resouceIntroductions.service';

/**
 * The introductions of one user across all resources and groups. For the managers who may read every access list
 * anyway; introducers read the lists of their own resources and groups.
 */
@ApiTags('Access Control')
@Controller('users/:userId/introductions')
export class UserIntroductionsController {
  constructor(private readonly resourceIntroductionsService: ResourceIntroductionsService) {}

  @Get()
  @AuthAny('resources.update', 'resources.access.manage')
  @ApiOperation({
    summary: 'Get all introductions of a user, to resources and resource groups',
    operationId: 'userIntroductionsGetMany',
  })
  @ApiResponse({ status: 200, type: [UserIntroductionDto] })
  @ApiResponse({ status: 403, description: 'Missing resources.update or resources.access.manage' })
  async getMany(@Param('userId', ParseIntPipe) userId: number): Promise<UserIntroductionDto[]> {
    return (await this.resourceIntroductionsService.getManyOfUser(userId)).map(toUserIntroductionDto);
  }
}
