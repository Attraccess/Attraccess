// A group conversation end to end: real stores and services, only the introducer list and delivery channels are fakes.
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Conversation, ConversationParticipant, Message, Resource, User } from '@attraccess/database-entities';
import {
  ConversationKind,
  MessageRecord,
  MessageReferenceType,
  ResourceIntroducerType,
  ResourceType,
} from '@attraccess/application-models';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmConversationStore } from './typeorm-conversation-store';
import { TypeOrmMessageNotificationStore } from './typeorm-message-notification-store';
import { NotificationChannel } from '../../../notifications/notification-types';
import { MessagingService } from '../../../messaging/messaging.service';
import { MessagingLiveService } from '../../../messaging/messaging-live.service';
import { MessageNotificationListener } from '../../../messaging/message-notification.listener';
import { MessageCreatedEvent } from '../../../messaging/events/message-created.event';

jest.setTimeout(120_000);

describe('introduction conversations (real PostgreSQL)', () => {
  let source: DataSource;
  let store: TypeOrmConversationStore;
  let service: MessagingService;
  let live: MessagingLiveService;
  let listener: MessageNotificationListener;
  let notifications: { dispatch: jest.Mock; sendEmailTemplate: jest.Mock };
  let introducers: { userId: number; role: ResourceIntroducerType }[];
  let events: MessageCreatedEvent[];
  let rateLimit: { assertWithinLimit: jest.Mock };
  let sequence = 0;

  beforeAll(async () => {
    source = await createTestDataSource();
    store = new TypeOrmConversationStore(
      source.getRepository(Conversation),
      source.getRepository(ConversationParticipant),
      source.getRepository(Message),
      source.getRepository(User),
      source.getRepository(Resource),
      source,
    );
  });

  afterAll(() => closeTestDataSource(source));

  beforeEach(() => {
    introducers = [];
    events = [];
    rateLimit = { assertWithinLimit: jest.fn() };
    notifications = { dispatch: jest.fn(), sendEmailTemplate: jest.fn() };
    live = new MessagingLiveService(store);
    service = new MessagingService(
      store,
      {} as never,
      { emit: (_name: string, event: MessageCreatedEvent) => events.push(event) } as never,
      live,
      rateLimit as never,
      { getNames: async () => introducers } as never,
    );
    listener = new MessageNotificationListener(
      new TypeOrmMessageNotificationStore(source.getRepository(ConversationParticipant), source.getRepository(User)),
      live,
      notifications as never,
    );
  });

  const addUser = (name: string) => {
    const username = `${name}-${++sequence}`;
    return source
      .getRepository(User)
      .save(source.getRepository(User).create({ username, email: `${username}@example.test` }));
  };
  const addResource = () =>
    source.getRepository(Resource).save({ name: `Lathe ${++sequence}`, type: ResourceType.Machine });
  const introducer = (user: User, role = ResourceIntroducerType.INTRODUCER) => ({ userId: user.id, role });
  const scenario = async () => {
    const [asker, ada, bea] = [await addUser('asker'), await addUser('ada'), await addUser('bea')];
    const resource = await addResource();
    introducers = [introducer(ada), introducer(bea)];
    const { conversation } = await service.requestIntroduction(resource.id, asker.id);
    return { asker, ada, bea, resource, id: conversation.id };
  };
  const members = async (id: number) => (await store.participantUserIds(id)).sort((a, b) => a - b);

  it('puts the asker and every introducer into one conversation, without maintainers or duplicates of the asker', async () => {
    const [asker, ada, bea, maintainer] = [
      await addUser('asker'),
      await addUser('ada'),
      await addUser('bea'),
      await addUser('maintainer'),
    ];
    const resource = await addResource();
    introducers = [
      introducer(asker),
      introducer(ada),
      introducer(bea),
      introducer(maintainer, ResourceIntroducerType.MAINTAINER),
    ];

    const { conversation, resourceName } = await service.requestIntroduction(resource.id, asker.id);

    expect(resourceName).toBe(resource.name);
    expect(await members(conversation.id)).toEqual([asker.id, ada.id, bea.id]);
    expect(rateLimit.assertWithinLimit).toHaveBeenCalledWith('contact', asker.id);
  });

  it('reopens the same conversation, adds new introducers and removes nobody', async () => {
    const { asker, ada, bea, resource, id } = await scenario();
    const cem = await addUser('cem');
    introducers = [introducer(bea), introducer(cem)];

    const { conversation } = await service.requestIntroduction(resource.id, asker.id);

    expect(conversation.id).toBe(id);
    expect(await members(id)).toEqual([asker.id, ada.id, bea.id, cem.id]);
  });

  describe('asking without a chat', () => {
    it('sends the request about the resource and remembers when', async () => {
      const { asker, ada, bea, resource, id } = await scenario();
      const receivers = [ada.id, bea.id];
      expect(await service.lastIntroductionRequestAt(resource.id, asker.id, receivers)).toBeNull();

      const message = await service.sendIntroductionRequest(resource.id, asker.id, 'Wann passt es?');

      expect(message).toMatchObject({ conversationId: id, senderId: asker.id, referenceId: resource.id });
      expect(rateLimit.assertWithinLimit.mock.calls.map(([scope]) => scope)).toEqual([
        'contact',
        'contact',
        'send_message',
      ]);
      expect(await service.lastIntroductionRequestAt(resource.id, asker.id, receivers)).toEqual(message.createdAt);
      // Somebody else, and the same person at another machine, did not ask.
      expect(await service.lastIntroductionRequestAt(resource.id, ada.id, receivers)).toBeNull();
      expect(await service.lastIntroductionRequestAt((await addResource()).id, asker.id, receivers)).toBeNull();
    });

    it('finds the request in the 1:1 conversation with the only introducer, not in one with anybody else', async () => {
      const [asker, ada, other] = [await addUser('asker'), await addUser('ada'), await addUser('other')];
      const resource = await addResource();
      introducers = [introducer(ada)];
      const reference = { referenceType: MessageReferenceType.RESOURCE, referenceId: resource.id };
      const unrelated = await service.getOrCreateConversation(asker.id, other.id);
      await service.sendMessage(unrelated.id, asker.id, 'Bist du fertig?', reference);
      expect(await service.lastIntroductionRequestAt(resource.id, asker.id, [ada.id])).toBeNull();

      const { createdAt } = await service.sendIntroductionRequest(resource.id, asker.id, 'Hallo');
      expect(await service.lastIntroductionRequestAt(resource.id, asker.id, [ada.id])).toEqual(createdAt);
    });
  });

  it('creates one conversation under concurrent requests', async () => {
    const [asker, ada, bea] = [await addUser('asker'), await addUser('ada'), await addUser('bea')];
    const resource = await addResource();
    introducers = [introducer(ada), introducer(bea)];

    const results = await Promise.all(
      Array.from({ length: 5 }, () => service.requestIntroduction(resource.id, asker.id)),
    );

    expect(new Set(results.map((result) => result.conversation.id)).size).toBe(1);
    expect(await source.getRepository(Conversation).countBy({ introductionResourceId: resource.id })).toBe(1);
    expect(await members(results[0].conversation.id)).toEqual([asker.id, ada.id, bea.id]);
  });

  it('uses the 1:1 conversation with a single introducer and never hands out a group as 1:1', async () => {
    const [asker, ada] = [await addUser('asker'), await addUser('ada')];
    const resource = await addResource();
    // A group that is down to two people (an account was removed) is still not the pair's 1:1 conversation.
    const group = await store.getOrCreateIntroductionConversation(resource.id, asker.id, [ada.id]);
    introducers = [introducer(ada)];

    const { conversation } = await service.requestIntroduction(resource.id, asker.id);

    expect(conversation.id).not.toBe(group.id);
    expect((await service.getOrCreateConversation(ada.id, asker.id)).id).toBe(conversation.id);
    const direct = (await service.listConversations(asker.id)).find((item) => item.id === conversation.id);
    expect(direct).toMatchObject({
      kind: ConversationKind.DIRECT,
      otherParticipant: { id: ada.id },
      introduction: null,
    });
  });

  it('refuses when nobody else can introduce the asker, or the resource does not exist', async () => {
    const asker = await addUser('asker');
    const resource = await addResource();
    introducers = [introducer(asker)];

    await expect(service.requestIntroduction(resource.id, asker.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.requestIntroduction(999_999, asker.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lists the group for every participant with its subject and the others', async () => {
    const { asker, ada, bea, resource, id } = await scenario();

    for (const [viewer, others] of [
      [asker, [ada.id, bea.id]],
      [ada, [asker.id, bea.id]],
      [bea, [asker.id, ada.id]],
    ] as const) {
      const [item] = await service.listConversations(viewer.id);
      expect(item).toMatchObject({
        id,
        kind: ConversationKind.INTRODUCTION,
        otherParticipant: null,
        otherParticipantOnline: false,
        introduction: { resourceId: resource.id, resourceName: resource.name, requesterId: asker.id },
      });
      expect(item.participants.map((user) => user.id).sort((a, b) => a - b)).toEqual(others);
      expect(item.participants[0]).not.toHaveProperty('email');
    }
  });

  it('counts unread messages and tracks the read state per participant', async () => {
    const { asker, ada, bea, id } = await scenario();
    await service.sendMessage(id, asker.id, 'Hi');
    await service.sendMessage(id, ada.id, 'Sure');

    expect(await service.getTotalUnreadCount(asker.id)).toBe(1);
    expect(await service.getTotalUnreadCount(ada.id)).toBe(1);
    expect(await service.getTotalUnreadCount(bea.id)).toBe(2);

    expect(await service.markConversationRead(id, bea.id)).toBe(0);
    expect(await service.getTotalUnreadCount(ada.id)).toBe(1);
  });

  it('delivers a message live to every other participant with its sender', async () => {
    const { asker, ada, bea, id } = await scenario();
    const received = new Map<number, MessageRecord[]>();
    for (const user of [asker, ada, bea]) {
      received.set(user.id, []);
      live.getUserMessageSubject(user.id).subscribe(({ data }) => received.get(user.id)?.push(data));
    }

    await service.sendMessage(id, ada.id, 'Sure');
    await live.notifyNewMessage(events[0]);

    expect(received.get(ada.id)).toEqual([]);
    for (const user of [asker, bea]) {
      expect(received.get(user.id)).toEqual([expect.objectContaining({ content: 'Sure' })]);
      expect(received.get(user.id)?.[0].sender).toMatchObject({ id: ada.id });
    }
  });

  it('notifies and emails every other participant', async () => {
    const { asker, ada, bea, id } = await scenario();
    notifications.dispatch.mockImplementation(async (request) => {
      if (!request.channels.includes(NotificationChannel.EMAIL)) return;
      for (const recipient of request.recipients) await request.sendEmail(recipient);
    });

    await service.sendMessage(id, asker.id, 'Hi');
    await listener.handleMessageCreated(events[0]);

    const [toast] = notifications.dispatch.mock.calls[0];
    expect(toast.channels).toEqual([NotificationChannel.TOAST]);
    expect(toast.recipients.map((r: User) => r.id).sort((a: number, b: number) => a - b)).toEqual([ada.id, bea.id]);
    expect(notifications.sendEmailTemplate.mock.calls.map(([recipient]) => recipient.id).sort((a, b) => a - b)).toEqual(
      [ada.id, bea.id],
    );
  });

  it('refuses everyone who is not a participant', async () => {
    const { id } = await scenario();
    const stranger = await addUser('stranger');

    await expect(service.listMessages(id, stranger.id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.sendMessage(id, stranger.id, 'Hi')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.markConversationRead(id, stranger.id)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await service.listConversations(stranger.id)).toEqual([]);
  });
});
