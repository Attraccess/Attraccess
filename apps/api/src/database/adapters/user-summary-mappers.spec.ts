import { BillingTransactionStatus } from '@attraccess/application-models';
import type { BillingTransaction, Message, User } from '@attraccess/database-entities';
import { toTransactionDetail } from './billing/billing-mappers';
import { toMessage, toMessagingUser } from './messaging/typeorm-conversation-store';
import { toActorUser } from './resources/maintenance-mappers';
import { expectOnlyUserSummaries, privateUserRecord } from '../../users-and-auth/users/user-summary.test-fixture';

const at = new Date('2026-09-28T10:00:00Z');

/** A stored user row as TypeORM reads it, with secrets, lock state and the password hash of its login. */
const userRow = (id: number) =>
  ({
    ...privateUserRecord(id),
    authenticationDetails: [{ id: 1, type: 'local_password', password: 'hash' }],
    userRoles: [{ roleId: 1 }],
  }) as unknown as User;

/** ATT-1449: the stores hand other users on as the user summary, so no response or live event can carry more. */
describe('store mappers name other users with a user summary', () => {
  it('maps the initiator of a billing transaction', () => {
    const row = {
      id: 1,
      userId: 2,
      createdAt: at,
      updatedAt: at,
      amount: 5,
      initiatorId: 3,
      initiator: userRow(3),
      resourceUsageId: null,
      refundOfId: null,
      status: BillingTransactionStatus.Completed,
      items: [],
    } as unknown as BillingTransaction;

    expect(expectOnlyUserSummaries(toTransactionDetail(row))).toEqual(['$.initiator']);
  });

  it('maps the sender of a message (lists and the live event) and the other participant of a conversation', () => {
    const message = {
      id: 1,
      conversationId: 4,
      senderId: 2,
      content: 'Hi',
      referenceType: null,
      referenceId: null,
      referenceLabel: null,
      referenceUrl: null,
      createdAt: at,
      sender: userRow(2),
    } as unknown as Message;

    expect(expectOnlyUserSummaries(toMessage(message))).toEqual(['$.sender']);
    expect(expectOnlyUserSummaries({ otherParticipant: toMessagingUser(userRow(3)) })).toEqual(['$.otherParticipant']);
  });

  it('maps the users of maintenances, requests, introducers and introductions', () => {
    expect(expectOnlyUserSummaries({ createdByUser: toActorUser(userRow(3)) })).toEqual(['$.createdByUser']);
    expect(toActorUser({ ...userRow(3), deletedAt: at } as User)?.isDeleted).toBe(true);
  });

  it('keeps an unread user absent and a deleted one null', () => {
    expect(toActorUser(undefined)).toBeUndefined();
    expect(toActorUser(null)).toBeNull();
  });
});
