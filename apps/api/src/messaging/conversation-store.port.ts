import type {
  ConversationParticipation,
  ConversationRecord,
  MessageRecord,
  MessagingUser,
  NewMessage,
} from '@attraccess/application-models';

/** Persistence of 1:1 and group conversations, their messages and each participant's read state. */
export const CONVERSATION_STORE = Symbol.for('attraccess.messaging.conversation-store');

export interface ConversationStore {
  isParticipant(conversationId: number, userId: number): Promise<boolean>;
  /** Marks everything up to `readAt` as read for the participant. */
  markRead(conversationId: number, userId: number, readAt: Date): Promise<void>;
  /** The conversations the user takes part in, with their read state. */
  listParticipations(userId: number): Promise<ConversationParticipation[]>;
  /** Messages of others in the conversation newer than `lastReadAt` (all of them when it is null). */
  countUnread(conversationId: number, userId: number, lastReadAt: Date | null): Promise<number>;
  userExists(userId: number): Promise<boolean>;
  /** Those of the users who can sign in: neither disabled nor deleted. */
  activeUserIds(userIds: number[]): Promise<number[]>;
  /** The oldest 1:1 conversation of exactly these two participants; never a group conversation. */
  findOneToOneConversation(userIdA: number, userIdB: number): Promise<ConversationRecord | null>;
  /** Creates the conversation and both participant entries atomically. */
  createOneToOneConversation(userIdA: number, userIdB: number): Promise<ConversationRecord>;
  /**
   * The one group conversation of this asker about this resource, created if missing. Users not yet in it are added,
   * nobody is removed. Safe against concurrent calls.
   */
  getOrCreateIntroductionConversation(
    resourceId: number,
    requesterId: number,
    introducerIds: number[],
  ): Promise<ConversationRecord>;
  /** The same for the group conversation in which this user asks everyone who manages the machine for help. */
  getOrCreateMachineHelpConversation(
    resourceId: number,
    requesterId: number,
    managerIds: number[],
  ): Promise<ConversationRecord>;
  /**
   * When this user last wrote about the resource to these introducers: in their introduction conversation or in the
   * 1:1 conversation with one of them. Only messages that reference the resource count.
   */
  lastIntroductionRequestAt(resourceId: number, requesterId: number, introducerIds: number[]): Promise<Date | null>;
  /** The display name of a resource a message may reference, or null when it does not exist. */
  findResourceName(resourceId: number): Promise<string | null>;
  /** Stores the message and bumps the conversation's update time. */
  appendMessage(message: NewMessage): Promise<MessageRecord>;
  findLastMessage(conversationId: number): Promise<MessageRecord | null>;
  findMessageWithSender(messageId: number): Promise<MessageRecord | null>;
  /** Everyone in the conversation except this user, in the order they joined. */
  listOtherParticipants(conversationId: number, userId: number): Promise<MessagingUser[]>;
  /** One page of messages, newest first, with their senders. */
  pageMessages(conversationId: number, page: number, limit: number): Promise<{ data: MessageRecord[]; total: number }>;
  participantUserIds(conversationId: number): Promise<number[]>;
}
