// "Contact manager" after a failed session end (ATT-1760): real conversations, faked permissions and sessions.
import { DataSource } from 'typeorm';
import { Conversation, ConversationParticipant, Message, Resource, User } from '@attraccess/database-entities';
import { ConversationKind, MessageReferenceType, ResourceType } from '@attraccess/application-models';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { MachineHelpService } from '../../../messaging/machine-help/machine-help.service';
import { NoMachineManagerError } from '../../../messaging/machine-help/no-machine-manager.error';
import { MessagingLiveService } from '../../../messaging/messaging-live.service';
import { MessagingService } from '../../../messaging/messaging.service';
import { NotAllowedToEndSessionError } from '../../../resources/usage/errors/not-allowed-to-end-session.error';
import { TypeOrmConversationStore } from './typeorm-conversation-store';

jest.setTimeout(120_000);

describe('asking the managers of a machine for help (real PostgreSQL)', () => {
  let source: DataSource;
  let store: TypeOrmConversationStore;
  let messaging: MessagingService;
  let service: MachineHelpService;
  let rateLimit: { assertWithinLimit: jest.Mock };
  let usage: { findSessionToEnd: jest.Mock; machineManagerIds: jest.Mock };
  /** Everybody who manages the machine, disabled or not. */
  let managers: User[];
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
    managers = [];
    rateLimit = { assertWithinLimit: jest.fn() };
    usage = {
      findSessionToEnd: jest.fn(async (_resourceId, sender) => ({ id: 9, userId: sender.id, user: sender })),
      machineManagerIds: jest.fn(async () => managers.map(({ id }) => id)),
    };
    messaging = new MessagingService(
      store,
      {} as never,
      { emit: jest.fn() } as never,
      new MessagingLiveService(store),
      rateLimit as never,
      { getNames: async () => [] } as never,
    );
    service = new MachineHelpService(store, messaging, rateLimit as never, usage as never);
  });

  const addUser = (name: string, fields: Partial<User> = {}) => {
    const username = `${name}-${++sequence}`;
    return source
      .getRepository(User)
      .save(source.getRepository(User).create({ username, email: `${username}@example.test`, ...fields }));
  };
  const addMachine = () =>
    source.getRepository(Resource).save({ name: `Lathe ${++sequence}`, type: ResourceType.Machine });
  const members = async (id: number) => (await store.participantUserIds(id)).sort((a, b) => a - b);

  it('opens one group per machine and sender for several managers, and uses it again', async () => {
    const [sender, ada, bea] = [await addUser('sender'), await addUser('ada'), await addUser('bea')];
    const [lathe, mill] = [await addMachine(), await addMachine()];
    managers = [ada, bea];

    const first = await service.askToEndSession(lathe.id, sender);
    const second = await service.askToEndSession(lathe.id, sender);
    const other = await service.askToEndSession(mill.id, sender);

    expect(second.conversationId).toBe(first.conversationId);
    expect(other.conversationId).not.toBe(first.conversationId);
    expect(await members(first.conversationId)).toEqual([sender.id, ada.id, bea.id]);
    expect(first).toMatchObject({
      senderId: sender.id,
      referenceType: MessageReferenceType.RESOURCE,
      referenceId: lathe.id,
    });
    expect(first.content).toContain(lathe.name);
    expect(first.content).toContain(sender.username);
    const item = (await messaging.listConversations(ada.id)).find(({ id }) => id === first.conversationId);
    expect(item).toMatchObject({
      kind: ConversationKind.MACHINE_HELP,
      otherParticipant: null,
      introduction: null,
      machineHelp: { resourceId: lathe.id, resourceName: lathe.name, requesterId: sender.id },
    });
  });

  it('writes to a single manager in their 1:1 conversation, never in a group left with two people', async () => {
    const [sender, ada] = [await addUser('sender'), await addUser('ada')];
    const machine = await addMachine();
    const group = await store.getOrCreateMachineHelpConversation(machine.id, sender.id, [ada.id]);
    managers = [ada];

    const message = await service.askToEndSession(machine.id, sender);

    expect(message.conversationId).not.toBe(group.id);
    expect((await messaging.getOrCreateConversation(ada.id, sender.id)).id).toBe(message.conversationId);
  });

  it('keeps the help and the introduction conversation of a machine apart', async () => {
    const [sender, ada, bea] = [await addUser('sender'), await addUser('ada'), await addUser('bea')];
    const machine = await addMachine();
    const introduction = await store.getOrCreateIntroductionConversation(machine.id, sender.id, [ada.id, bea.id]);
    managers = [ada, bea];

    expect((await service.askToEndSession(machine.id, sender)).conversationId).not.toBe(introduction.id);
  });

  it('leaves out the sender and disabled accounts', async () => {
    const [sender, gone] = [await addUser('sender'), await addUser('gone', { isDisabled: true })];
    const machine = await addMachine();
    managers = [sender, gone];

    await expect(service.askToEndSession(machine.id, sender)).rejects.toBeInstanceOf(NoMachineManagerError);
  });

  it('drops people from the group who no longer manage the machine or were disabled', async () => {
    const [sender, ada, bea] = [await addUser('sender'), await addUser('ada'), await addUser('bea')];
    const [cleo, dan] = [await addUser('cleo'), await addUser('dan')];
    const machine = await addMachine();
    managers = [ada, bea, cleo, dan];
    const { conversationId } = await service.askToEndSession(machine.id, sender);

    managers = [ada, bea, cleo];
    await source.getRepository(User).update({ id: cleo.id }, { isDisabled: true });

    expect((await service.askToEndSession(machine.id, sender)).conversationId).toBe(conversationId);
    expect(await members(conversationId)).toEqual([sender.id, ada.id, bea.id]);
  });

  it('creates one group when the button is pressed on two devices at once', async () => {
    const [sender, ada, bea] = [await addUser('sender'), await addUser('ada'), await addUser('bea')];
    const machine = await addMachine();
    managers = [ada, bea];

    const messages = await Promise.all([1, 2, 3].map(() => service.askToEndSession(machine.id, sender)));

    expect(new Set(messages.map(({ conversationId }) => conversationId)).size).toBe(1);
  });

  it('writes in the language of the sender and says whose session it is', async () => {
    const [sender, owner, ada] = [
      await addUser('sender', { locale: 'de' }),
      await addUser('owner'),
      await addUser('ada'),
    ];
    const machine = await addMachine();
    managers = [ada];
    usage.findSessionToEnd.mockResolvedValue({ id: 9, userId: owner.id, user: owner });

    const { content } = await service.askToEndSession(machine.id, sender, 9);

    expect(usage.findSessionToEnd).toHaveBeenCalledWith(machine.id, sender, 9);
    expect(content).toMatch(/^Hallo, hier ist sender-\d+\. Ich kann die Sitzung von owner-\d+ an Lathe/);
  });

  it('sends nothing when the sender may not end the session, or sends too much', async () => {
    const [sender, ada, bea] = [await addUser('sender'), await addUser('ada'), await addUser('bea')];
    const machine = await addMachine();
    managers = [ada, bea];
    usage.findSessionToEnd.mockRejectedValueOnce(new NotAllowedToEndSessionError());
    await expect(service.askToEndSession(machine.id, sender)).rejects.toBeInstanceOf(NotAllowedToEndSessionError);

    rateLimit.assertWithinLimit.mockRejectedValue(new Error('too many'));
    await expect(service.askToEndSession(machine.id, sender)).rejects.toThrow('too many');
    expect(await source.getRepository(Message).countBy({ senderId: sender.id })).toBe(0);
  });
});
