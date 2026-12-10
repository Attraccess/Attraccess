import { ApiProperty } from '@nestjs/swagger';
import { ConversationKind, type MessageRecord, type MessagingUser } from '@attraccess/application-models';
import { UserSummaryDto } from '../../users-and-auth/users/dtos/paginatedUsersResponse.dto';
import { Message } from './message.dto';

export class ConversationIntroductionDto {
  @ApiProperty({
    description: 'The resource the introduction is asked for; null when the viewer may not see it',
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

  @ApiProperty({ description: 'The user who asked for the introduction', type: Number, nullable: true })
  requesterId!: number | null;
}

export class ConversationListItemDto {
  @ApiProperty({
    description: 'The unique identifier of the conversation',
    example: 1,
  })
  id!: number;

  @ApiProperty({
    description: 'A 1:1 conversation, or an introduction group conversation with several participants',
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
    description: 'What an introduction group conversation is about; null for 1:1 conversations',
    type: () => ConversationIntroductionDto,
    nullable: true,
  })
  introduction!: ConversationIntroductionDto | null;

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
