import type { UserSummary } from './user-summary';
import type { MessageReferenceType } from './message';

/** A conversation participant or sender: the shared user summary (ATT-1449). */
export type MessagingUser = UserSummary;

export interface ConversationRecord {
  id: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface MessageRecord {
  id: number;
  conversationId: number;
  senderId: number;
  content: string;
  referenceType: MessageReferenceType | null;
  referenceId: number | null;
  referenceLabel: string | null;
  referenceUrl: string | null;
  createdAt: Date;
  /** Present when the message was read together with its sender. */
  sender?: MessagingUser;
}

export interface NewMessage {
  conversationId: number;
  senderId: number;
  content: string;
  referenceType: MessageReferenceType | null;
  referenceId: number | null;
  referenceLabel: string | null;
  referenceUrl: string | null;
}

/** One user's membership of a conversation with the state of their inbox. */
export interface ConversationParticipation {
  participantId: number;
  conversationId: number;
  userId: number;
  lastReadAt: Date | null;
  lastNotifiedAt: Date | null;
  conversationUpdatedAt: Date;
  /** Set for introduction group conversations only; a 1:1 conversation has null in both. */
  introductionResourceId: number | null;
  introductionRequesterId: number | null;
}

export enum ConversationKind {
  DIRECT = 'direct',
  INTRODUCTION = 'introduction',
}
