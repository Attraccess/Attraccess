import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, MoreThan, Not, Repository } from 'typeorm';
import { Conversation, ConversationParticipant, Message, Resource, User } from '@attraccess/database-entities';
import {
  ConversationParticipation,
  ConversationRecord,
  MessageRecord,
  MessageReferenceType,
  MessagingUser,
  NewMessage,
  toUserSummary,
} from '@attraccess/application-models';
import { ConversationStore } from '../../../messaging/conversation-store.port';

/** A participant or sender as conversations show them: the user summary (ATT-1449). */
export const toMessagingUser = (user: User): MessagingUser => toUserSummary(user);

const toConversation = (row: Conversation): ConversationRecord => ({
  id: row.id,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

export const toMessage = (row: Message): MessageRecord => ({
  id: row.id,
  conversationId: row.conversationId,
  senderId: row.senderId,
  content: row.content,
  referenceType: row.referenceType,
  referenceId: row.referenceId,
  referenceLabel: row.referenceLabel,
  referenceUrl: row.referenceUrl,
  createdAt: row.createdAt,
  ...(row.sender ? { sender: toMessagingUser(row.sender) } : {}),
});

@Injectable()
export class TypeOrmConversationStore implements ConversationStore {
  constructor(
    @InjectRepository(Conversation) private readonly conversations: Repository<Conversation>,
    @InjectRepository(ConversationParticipant) private readonly participants: Repository<ConversationParticipant>,
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Resource) private readonly resources: Repository<Resource>,
    private readonly dataSource: DataSource,
  ) {}

  async isParticipant(conversationId: number, userId: number): Promise<boolean> {
    return (await this.participants.findOne({ where: { conversationId, userId } })) !== null;
  }

  async markRead(conversationId: number, userId: number, readAt: Date): Promise<void> {
    await this.participants.update({ conversationId, userId }, { lastReadAt: readAt });
  }

  async listParticipations(userId: number): Promise<ConversationParticipation[]> {
    const rows = await this.participants.find({ where: { userId }, relations: { conversation: true } });
    return rows.map((row) => ({
      participantId: row.id,
      conversationId: row.conversationId,
      userId: row.userId,
      lastReadAt: row.lastReadAt,
      lastNotifiedAt: row.lastNotifiedAt,
      conversationUpdatedAt: row.conversation.updatedAt,
      introductionResourceId: row.conversation.introductionResourceId,
      introductionRequesterId: row.conversation.introductionRequesterId,
      machineHelpResourceId: row.conversation.machineHelpResourceId,
      machineHelpRequesterId: row.conversation.machineHelpRequesterId,
    }));
  }

  countUnread(conversationId: number, userId: number, lastReadAt: Date | null): Promise<number> {
    return this.messages.count({
      where: {
        conversationId,
        senderId: Not(userId),
        ...(lastReadAt ? { createdAt: MoreThan(lastReadAt) } : {}),
      },
    });
  }

  async userExists(userId: number): Promise<boolean> {
    return (await this.users.findOne({ where: { id: userId } })) !== null;
  }

  async activeUserIds(userIds: number[]): Promise<number[]> {
    if (userIds.length === 0) return [];
    const rows = await this.users.find({ where: { id: In(userIds), isDisabled: false }, select: { id: true } });
    return rows.map((row) => row.id);
  }

  async findOneToOneConversation(userIdA: number, userIdB: number): Promise<ConversationRecord | null> {
    const row = await this.participants
      .createQueryBuilder('participant')
      .innerJoin('participant.conversation', 'conversation')
      .select('participant.conversationId', 'conversationId')
      .where('conversation.introductionResourceId IS NULL AND conversation.machineHelpResourceId IS NULL')
      .groupBy('participant.conversationId')
      .having('COUNT(*) = 2')
      .andHaving('SUM(CASE WHEN participant.userId IN (:...ids) THEN 1 ELSE 0 END) = 2', {
        ids: [userIdA, userIdB],
      })
      .orderBy('participant.conversationId', 'ASC')
      .getRawOne<{ conversationId: number }>();

    if (!row) {
      return null;
    }

    const conversation = await this.conversations.findOne({ where: { id: row.conversationId } });
    return conversation ? toConversation(conversation) : null;
  }

  createOneToOneConversation(userIdA: number, userIdB: number): Promise<ConversationRecord> {
    return this.dataSource.transaction(async (manager) => {
      const conversation = await manager.save(manager.create(Conversation, {}));
      await manager.save([
        manager.create(ConversationParticipant, { conversationId: conversation.id, userId: userIdA }),
        manager.create(ConversationParticipant, { conversationId: conversation.id, userId: userIdB }),
      ]);
      return toConversation(conversation);
    });
  }

  getOrCreateIntroductionConversation(
    resourceId: number,
    requesterId: number,
    introducerIds: number[],
  ): Promise<ConversationRecord> {
    return this.getOrCreateGroupConversation(
      { introductionResourceId: resourceId, introductionRequesterId: requesterId },
      [requesterId, ...introducerIds],
    );
  }

  getOrCreateMachineHelpConversation(
    resourceId: number,
    requesterId: number,
    managerIds: number[],
  ): Promise<ConversationRecord> {
    return this.getOrCreateGroupConversation(
      { machineHelpResourceId: resourceId, machineHelpRequesterId: requesterId },
      [requesterId, ...managerIds],
      // Somebody who no longer manages the machine, or may not sign in, gets no further messages.
      { onlyThese: true },
    );
  }

  private getOrCreateGroupConversation(
    key: Partial<
      Pick<
        Conversation,
        'introductionResourceId' | 'introductionRequesterId' | 'machineHelpResourceId' | 'machineHelpRequesterId'
      >
    >,
    participantIds: number[],
    { onlyThese = false } = {},
  ): Promise<ConversationRecord> {
    return this.dataSource.transaction(async (manager) => {
      // A concurrent insert of the same key makes this one wait and then do nothing, so both read the same row.
      await manager
        .createQueryBuilder()
        .insert()
        .into(Conversation)
        // A copy: TypeORM writes the generated columns back into the inserted object.
        .values({ ...key })
        .orIgnore()
        .execute();
      const conversation = await manager.findOneByOrFail(Conversation, key);
      await manager
        .createQueryBuilder()
        .insert()
        .into(ConversationParticipant)
        .values(participantIds.map((userId) => ({ conversationId: conversation.id, userId })))
        .orIgnore()
        .execute();
      if (onlyThese) {
        await manager.delete(ConversationParticipant, {
          conversationId: conversation.id,
          userId: Not(In(participantIds)),
        });
      }
      return toConversation(conversation);
    });
  }

  async lastIntroductionRequestAt(
    resourceId: number,
    requesterId: number,
    introducerIds: number[],
  ): Promise<Date | null> {
    const query = this.messages
      .createQueryBuilder('message')
      .select(['message.id', 'message.createdAt'])
      .innerJoin(Conversation, 'conversation', 'conversation.id = message.conversationId')
      .where('message.senderId = :requesterId', { requesterId })
      .andWhere('message.referenceType = :type AND message.referenceId = :resourceId', {
        type: MessageReferenceType.RESOURCE,
        resourceId,
      })
      .orderBy('message.createdAt', 'DESC')
      .addOrderBy('message.id', 'DESC')
      .limit(1);
    const inGroup =
      'conversation.introductionResourceId = :resourceId AND conversation.introductionRequesterId = :requesterId';
    if (introducerIds.length === 0) query.andWhere(inGroup);
    else {
      const withIntroducer = this.participants
        .createQueryBuilder('participant')
        .select('1')
        .where('participant.conversationId = conversation.id AND participant.userId IN (:...introducerIds)')
        .getQuery();
      const isDirect = 'conversation.introductionResourceId IS NULL AND conversation.machineHelpResourceId IS NULL';
      query.andWhere(`((${inGroup}) OR (${isDirect} AND EXISTS (${withIntroducer})))`, { introducerIds });
    }
    return (await query.getOne())?.createdAt ?? null;
  }

  async findResourceName(resourceId: number): Promise<string | null> {
    const resource = await this.resources.findOne({ where: { id: resourceId } });
    return resource ? resource.name : null;
  }

  async appendMessage(message: NewMessage): Promise<MessageRecord> {
    const saved = await this.messages.save(this.messages.create(message));
    await this.conversations.update({ id: message.conversationId }, { updatedAt: new Date() });
    return toMessage(saved);
  }

  async findLastMessage(conversationId: number): Promise<MessageRecord | null> {
    const row = await this.messages.findOne({
      where: { conversationId },
      relations: { sender: true },
      order: { createdAt: 'DESC' },
    });
    return row ? toMessage(row) : null;
  }

  async findMessageWithSender(messageId: number): Promise<MessageRecord | null> {
    const row = await this.messages.findOne({ where: { id: messageId }, relations: { sender: true } });
    return row ? toMessage(row) : null;
  }

  async listOtherParticipants(conversationId: number, userId: number): Promise<MessagingUser[]> {
    const rows = await this.participants.find({
      where: { conversationId, userId: Not(userId) },
      relations: { user: true },
      order: { id: 'ASC' },
    });
    return rows.flatMap((row) => (row.user ? [toMessagingUser(row.user)] : []));
  }

  async pageMessages(
    conversationId: number,
    page: number,
    limit: number,
  ): Promise<{ data: MessageRecord[]; total: number }> {
    const [rows, total] = await this.messages.findAndCount({
      where: { conversationId },
      relations: { sender: true },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data: rows.map(toMessage), total };
  }

  async participantUserIds(conversationId: number): Promise<number[]> {
    const rows = await this.participants.find({ where: { conversationId } });
    return rows.map((row) => row.userId);
  }
}
