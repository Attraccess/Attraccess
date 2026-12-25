import { EmulatedCard } from '../card-crypto/card-emulator.test-fixture';
import { createRelayReader, createServices, detect, UID } from './card-relay.test-fixture';

describe('when a card was last seen', () => {
  async function enrolled() {
    const services = createServices();
    const card = new EmulatedCard('desfire');
    const reader = createRelayReader(card, services.conversations);
    const enrollment = {
      userId: services.user.id,
      auditPrincipal: { userId: services.user.id, authenticationMethod: 'session' as const },
    };
    expect(await services.operations.enroll(reader.socket, detect(), enrollment)).toEqual({ ok: true });
    services.cardStore.recordSeen.mockClear();
    const plugin = () =>
      services.operations.verifyPluginCard({
        pluginId: 'p'.repeat(21),
        device: 'door',
        uid: UID,
        exchange: async (apdu: Uint8Array) => new Uint8Array(card.transceive(Buffer.from(apdu))),
      });
    return { ...services, card, reader, plugin };
  }

  it.each(['tap', 'supervisor', 'mass-introduction', 'introduction-grant'] as const)(
    'is recorded for an accepted %s',
    async (purpose) => {
      const { operations, reader, cards, cardStore } = await enrolled();

      expect((await operations.verifyCard(reader.socket, purpose, detect())).ok).toBe(true);

      expect(cardStore.recordSeen.mock.calls).toEqual([[cards[0].id, expect.any(Date)]]);
    },
  );

  it('is recorded for a UID-only card only while such cards are allowed', async () => {
    const { operations, conversations, attractapService, cards, cardStore, settings, user } = createServices();
    await attractapService.createNFCCard(user, { uid: UID, type: 'uid-only', keyNo: null, key: null });
    const tap = () =>
      operations.verifyCard(createRelayReader(null, conversations).socket, 'tap', { ...detect(), sak: 0x00 });

    expect((await tap()).ok).toBe(false);
    expect(cardStore.recordSeen).not.toHaveBeenCalled();

    settings.uidOnlyAllowed = true;
    expect((await tap()).ok).toBe(true);
    expect(cardStore.recordSeen.mock.calls).toEqual([[cards[0].id, expect.any(Date)]]);
  });

  it('is recorded for a card accepted for a plugin device', async () => {
    const { plugin, cards, cardStore } = await enrolled();

    expect((await plugin()).ok).toBe(true);

    expect(cardStore.recordSeen.mock.calls).toEqual([[cards[0].id, expect.any(Date)]]);
  });

  it('is not recorded for the card of a disabled user', async () => {
    const { operations, reader, plugin, cards, cardStore } = await enrolled();
    cards[0].user = { ...cards[0].user, isDisabled: true };

    expect((await operations.verifyCard(reader.socket, 'tap', detect())).ok).toBe(false);
    expect((await plugin()).ok).toBe(false);

    expect(cardStore.recordSeen).not.toHaveBeenCalled();
  });

  it('is not recorded for a card that does not prove its key', async () => {
    const { operations, conversations, cardStore } = await enrolled();
    const copy = createRelayReader(new EmulatedCard('desfire'), conversations);

    expect((await operations.verifyCard(copy.socket, 'tap', detect())).ok).toBe(false);

    expect(cardStore.recordSeen).not.toHaveBeenCalled();
  });

  it('neither delays nor fails the check', async () => {
    const { operations, reader, cardStore } = await enrolled();
    cardStore.recordSeen.mockReturnValueOnce(new Promise(() => undefined));
    expect((await operations.verifyCard(reader.socket, 'tap', detect())).ok).toBe(true);

    cardStore.recordSeen.mockRejectedValueOnce(new Error('database is busy'));
    expect((await operations.verifyCard(reader.socket, 'tap', detect())).ok).toBe(true);
    await new Promise(setImmediate);
  });
});
