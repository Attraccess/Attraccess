import { Auth } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Param, ParseIntPipe } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ResourceListVisible } from '../../visibility/resource-list-visible.interceptor';
import { FailedSessionEndRuleResponseDto } from '../dtos/failedSessionEndRule.response.dto';
import { IpadStopLocks } from './ipad-stop-locks';

@ApiTags('Resources')
@ResourceListVisible()
@Controller('resources/:resourceId/failed-session-end-rule')
export class FailedSessionEndRuleController {
  constructor(private readonly ipadLocks: IpadStopLocks) {}

  @Get()
  @Auth('resources.update')
  @ApiOperation({
    summary: 'Ask whether something fixes what a failed session end of the resource does',
    operationId: 'resourceFailedSessionEndRule',
  })
  @ApiResponse({ status: 200, description: 'What fixes it', type: FailedSessionEndRuleResponseDto })
  async getRule(@Param('resourceId', ParseIntPipe) resourceId: number): Promise<FailedSessionEndRuleResponseDto> {
    return { ipads: await this.ipadLocks.find(resourceId) };
  }
}
