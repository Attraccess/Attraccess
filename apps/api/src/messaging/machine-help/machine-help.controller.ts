import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Param, ParseIntPipe, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ResourceListVisible } from '../../resources/visibility/resource-list-visible.interceptor';
import { ContactResponseDto } from '../dtos/contactResponse.dto';
import { MachineHelpService } from './machine-help.service';
import { RequestMachineHelpDto } from './request-machine-help.dto';

@ApiTags('Messaging')
@ResourceListVisible()
@Controller('messaging/resources/:resourceId/session-end-help')
export class MachineHelpController {
  constructor(private readonly machineHelp: MachineHelpService) {}

  @Post()
  @Auth()
  @ApiOperation({
    summary: 'Tell everyone who manages a machine that you cannot end a session on it',
    description: 'Sends a ready-made message in your language, in a conversation with all of them.',
    operationId: 'messagingRequestSessionEndHelp',
  })
  @ApiResponse({ status: 201, description: 'The conversation the message was sent to', type: ContactResponseDto })
  @ApiResponse({ status: 400, description: 'The session is not running on this machine (any more)' })
  @ApiResponse({ status: 403, description: 'You may not end this session' })
  @ApiResponse({ status: 404, description: 'Nobody else manages the machine (code NO_MACHINE_MANAGER)' })
  @ApiResponse({ status: 429, description: 'You are sending messages too quickly' })
  async requestHelp(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Body() dto: RequestMachineHelpDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ContactResponseDto> {
    const message = await this.machineHelp.askToEndSession(resourceId, req.user, dto.usageId);
    return { conversationId: message.conversationId, suggestedMessage: null };
  }
}
