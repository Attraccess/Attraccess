import { ApiProperty } from '@nestjs/swagger';
import { ConversationKind, type MessageRecord, type MessagingUser } from '@attraccess/application-models';
import { UserSummaryDto } from '../../users-and-auth/users/dtos/paginatedUsersResponse.dto';
import { Message } from './message.dto';

/** What a group conversation is about. */
export class ConversationTopicDto {
  @ApiProperty({
    description: 'The resource the conversation is about; null when the viewer may not see it',
    type: Number,
    nullable: true,
    example: 1,
  })
  resourceId!: number | null;

  @ApiProperty({
    description: 'Its name; null when the resource is gone or the viewer may not see it',
    type: String,
    nullable: true,
  })
  resourceName!: string | null;

  @ApiProperty({ description: 'The user who asked for the introduction or for help', type: Number, nullable: true })
  requesterId!: number | null;
}

export class ConversationListItemDto {
  @ApiProperty({
    description: 'The unique identifier of the conversation',
    example: 1,
  })
  id!: number;

  @ApiProperty({
    description: 'A 1:1 conversation, or a group conversation about an introduction or about help with a machine',
    enum: ConversationKind,
    enumName: 'ConversationKind',
  })
  kind!: ConversationKind;

  @ApiProperty({
    description: 'The other participant of a 1:1 conversation; null for group conversations',
    nullable: true,
    type: () => UserSummaryDto,
  })
  otherParticipant!: MessagingUser | null;

  @ApiProperty({
    description: 'Whether the other participant currently has an open live messaging stream',
    example: true,
  })
  otherParticipantOnline!: boolean;

  @ApiProperty({
    description: 'Everyone in the conversation except the authenticated user',
    type: () => [UserSummaryDto],
  })
  participants!: MessagingUser[];

  @ApiProperty({
    description: 'What an introduction group conversation is about; null for other conversations',
    type: () => ConversationTopicDto,
    nullable: true,
  })
  introduction!: ConversationTopicDto | null;

  @ApiProperty({
    description:
      'What a conversation with everyone who manages a machine is about, when somebody could not end a session on it; null for other conversations',
    type: () => ConversationTopicDto,
    nullable: true,
  })
  machineHelp!: ConversationTopicDto | null;

  @ApiProperty({
    description: 'The most recent message in the conversation',
    type: () => Message,
    nullable: true,
  })
  lastMessage!: MessageRecord | null;

  @ApiProperty({
    description: 'When this conversation was last updated',
    example: '2025-01-18T12:30:00.000Z',
  })
  updatedAt!: Date;

  @ApiProperty({
    description: 'Number of messages in this conversation the authenticated user has not read yet',
    example: 3,
  })
  unreadCount!: number;
}
