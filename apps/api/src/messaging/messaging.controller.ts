import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  Sse,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { MessageRecord, MessageReferenceType } from '@attraccess/application-models';
import { Observable } from 'rxjs';
import { MessagingService } from './messaging.service';
import { MessagingLiveService } from './messaging-live.service';
import { SseInstrumentation } from '../metrics/instrumentation/sse/sse.helper';
import { Message } from './dtos/message.dto';
import { ContactResponseDto } from './dtos/contactResponse.dto';
import { SendMessageDto } from './dtos/sendMessage.dto';
import { ListMessagesQueryDto } from './dtos/listMessagesQuery.dto';
import { ListMessagesResponseDto } from './dtos/listMessagesResponse.dto';
import { ConversationListItemDto, ConversationTopicDto } from './dtos/conversationListItem.dto';
import { UnreadCountResponseDto } from './dtos/unreadCountResponse.dto';
import { ResourceActivityVisibilityService } from '../resources/usage/authorization/resource-activity-visibility.service';
import { ResourceListVisibilityService } from '../resources/visibility/resource-list-visibility.service';
import { ResourceListVisible } from '../resources/visibility/resource-list-visible.interceptor';

@ApiTags('Messaging')
@Controller('messaging')
export class MessagingController {
  constructor(
    private readonly messagingService: MessagingService,
    private readonly messagingLiveService: MessagingLiveService,
    private readonly sse: SseInstrumentation,
    private readonly activityVisibility: ResourceActivityVisibilityService,
    private readonly listVisibility: ResourceListVisibilityService,
  ) {}

  @Sse('live')
  @Auth()
  @ApiOperation({ summary: 'Subscribe to live new messages for the authenticated user', operationId: 'messagingLive' })
  streamMessages(@Req() req: AuthenticatedRequest): Observable<{ data: MessageRecord }> {
    const subject = this.messagingLiveService.getUserMessageSubject(req.user.id);
    return this.messagingLiveService.trackPresence(req.user.id, this.sse.wrap('messaging', subject.asObservable()));
  }

  @Post('users/:userId/contact')
  @Auth()
  @ApiOperation({
    summary: 'Get or create a 1:1 conversation with a target user',
    operationId: 'messagingContactUser',
  })
  @ApiResponse({ status: 201, description: 'The existing or newly created conversation', type: ContactResponseDto })
  @ApiResponse({ status: 429, description: 'Contact rate limit exceeded' })
  async contactUser(
    @Param('userId', ParseIntPipe) userId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<ContactResponseDto> {
    const conversation = await this.messagingService.getOrCreateConversation(req.user.id, userId);
    return { conversationId: conversation.id, suggestedMessage: null };
  }

  @Post('resources/:resourceId/contact')
  @Auth()
  // A machine hidden from the caller answers like one that does not exist (ATT-843), before the activity rule.
  @ResourceListVisible()
  @ApiOperation({
    summary: 'Resolve the active holder of a resource and open a 1:1 conversation with them',
    operationId: 'messagingContactResourceHolder',
  })
  @ApiResponse({ status: 201, description: 'The conversation with the resource holder', type: ContactResponseDto })
  @ApiResponse({ status: 403, description: 'Forbidden - The user may not see who is using this resource' })
  @ApiQuery({
    name: 'userId',
    required: false,
    type: Number,
    description: 'Whose session to contact when several are active',
  })
  @ApiResponse({ status: 404, description: 'No active session for this resource, or the resource is not visible' })
  @ApiResponse({ status: 429, description: 'Contact rate limit exceeded' })
  async contactResourceHolder(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Req() req: AuthenticatedRequest,
    @Query('userId', new ParseIntPipe({ optional: true })) userId?: number,
  ): Promise<ContactResponseDto> {
    // The conversation names the holder, so it needs the same access as seeing who uses the machine.
    // Checked before the lookup so free and in-use machines answer alike.
    if ((await this.activityVisibility.resolve(req.user, resourceId)) !== 'full') {
      throw new ForbiddenException('You cannot see who is using this resource');
    }
    const holder = await this.messagingService.resolveResourceHolder(resourceId, userId);
    if (!holder) {
      throw new NotFoundException(`No active session found for resource with ID ${resourceId}`);
    }

    const conversation = await this.messagingService.getOrCreateConversation(req.user.id, holder.id);

    return {
      conversationId: conversation.id,
      suggestedMessage: {
        content: 'Hi, are you currently using this resource?',
        referenceType: MessageReferenceType.RESOURCE,
        referenceId: resourceId,
      },
    };
  }

  @Post('resources/:resourceId/introduction-request')
  // The permission of the introducer names list, which the conversation reveals too.
  @Auth('resources.read')
  @ResourceListVisible()
  @ApiOperation({
    summary: 'Open a conversation with everyone who can introduce you to a resource',
    operationId: 'messagingRequestIntroduction',
  })
  @ApiResponse({ status: 201, description: 'The conversation with the introducers', type: ContactResponseDto })
  @ApiResponse({ status: 404, description: 'Nobody else can introduce you, or the resource is not visible' })
  @ApiResponse({ status: 429, description: 'Contact rate limit exceeded' })
  async requestIntroduction(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<ContactResponseDto> {
    const { conversation, resourceName } = await this.messagingService.requestIntroduction(resourceId, req.user.id);
    return {
      conversationId: conversation.id,
      suggestedMessage: {
        content: `Hi, I'd like an introduction to ${resourceName}.`,
        referenceType: MessageReferenceType.RESOURCE,
        referenceId: resourceId,
      },
    };
  }

  @Get('conversations')
  @Auth()
  @ApiOperation({
    summary: 'List the authenticated user inbox conversations',
    operationId: 'messagingListConversations',
  })
  @ApiResponse({ status: 200, description: 'The inbox conversations', type: [ConversationListItemDto] })
  async listConversations(@Req() req: AuthenticatedRequest): Promise<ConversationListItemDto[]> {
    const items = await this.messagingService.listConversations(req.user.id);
    // A group conversation about a machine hidden from the viewer names it no more than a message reference does
    // (ATT-843).
    const about = items.flatMap(({ introduction, machineHelp }) => {
      const resourceId = (introduction ?? machineHelp)?.resourceId;
      return resourceId == null ? [] : [resourceId];
    });
    const visible = new Set(await this.listVisibility.filterVisible(req.user, about));
    const shown = (topic: ConversationTopicDto | null) =>
      topic?.resourceId != null && !visible.has(topic.resourceId)
        ? { ...topic, resourceId: null, resourceName: null }
        : topic;
    return items.map((item) => ({
      ...item,
      introduction: shown(item.introduction),
      machineHelp: shown(item.machineHelp),
    }));
  }

  @Get('unread-count')
  @Auth()
  @ApiOperation({
    summary: 'Get the total number of unread messages for the authenticated user',
    operationId: 'messagingGetUnreadCount',
  })
  @ApiResponse({ status: 200, description: 'The total unread message count', type: UnreadCountResponseDto })
  async getUnreadCount(@Req() req: AuthenticatedRequest): Promise<UnreadCountResponseDto> {
    return { total: await this.messagingService.getTotalUnreadCount(req.user.id) };
  }

  @Post('conversations/:id/read')
  @Auth()
  @ApiOperation({
    summary: 'Mark a conversation as read for the authenticated user',
    operationId: 'messagingMarkConversationRead',
  })
  @ApiResponse({ status: 201, description: 'The updated total unread message count', type: UnreadCountResponseDto })
  @ApiResponse({ status: 403, description: 'You are not a participant of this conversation' })
  async markConversationRead(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<UnreadCountResponseDto> {
    return { total: await this.messagingService.markConversationRead(id, req.user.id) };
  }

  @Get('conversations/:id/messages')
  @Auth()
  @ApiOperation({ summary: 'List paginated messages of a conversation', operationId: 'messagingListMessages' })
  @ApiResponse({ status: 200, description: 'The paginated messages', type: ListMessagesResponseDto })
  @ApiResponse({ status: 403, description: 'You are not a participant of this conversation' })
  async listMessages(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: ListMessagesQueryDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ListMessagesResponseDto> {
    return this.messagingService.listMessages(id, req.user.id, query.page, query.limit);
  }

  @Post('conversations/:id/messages')
  @Auth()
  @ApiOperation({ summary: 'Send a message to a conversation', operationId: 'messagingSendMessage' })
  @ApiResponse({ status: 201, description: 'The created message', type: Message })
  @ApiResponse({ status: 403, description: 'You are not a participant of this conversation' })
  @ApiResponse({ status: 429, description: 'Message send rate limit exceeded' })
  async sendMessage(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SendMessageDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<MessageRecord> {
    const reference =
      dto.referenceType !== undefined && dto.referenceId !== undefined
        ? { referenceType: dto.referenceType, referenceId: dto.referenceId }
        : undefined;
    // A machine hidden from the sender gets no name label, the same as an id that does not exist (ATT-843).
    const labelReference =
      reference?.referenceType !== MessageReferenceType.RESOURCE ||
      (await this.listVisibility.canSee(req.user, reference.referenceId));
    return this.messagingService.sendMessage(id, req.user.id, dto.content, reference, { labelReference });
  }
}
