import { createPluginCardsContext } from './plugin-cards-context';

describe('createPluginCardsContext counting an unknown card', () => {
  const notFound = () => ({ verifyPluginCard: async () => ({ ok: false, reason: 'CARD_NOT_FOUND' }) }) as never;
  const request = { uid: '04aa', device: 'd', channel: { exchange: async () => new Uint8Array() } };

  it.each([
    ['rejects', () => Promise.reject(new Error('database away'))],
    [
      'throws before it returns a promise (the host is not bootstrapped)',
      () => {
        throw new Error('host not ready');
      },
    ],
  ])('still resolves with CARD_NOT_FOUND when counting %s', async (_label, count) => {
    const onUnknownCard = jest.fn(count);
    const cards = createPluginCardsContext('acme', notFound, undefined, onUnknownCard);

    await expect(cards.authenticate(request)).resolves.toEqual({ ok: false, reason: 'CARD_NOT_FOUND' });
    expect(onUnknownCard).toHaveBeenCalledWith('d');
  });

  it('counts nothing for a card that was found', async () => {
    const onUnknownCard = jest.fn(async () => undefined);
    const cards = createPluginCardsContext(
      'acme',
      () => ({ verifyPluginCard: async () => ({ ok: false, reason: 'CARD_NOT_ACTIVE' }) }) as never,
      undefined,
      onUnknownCard,
    );

    await expect(cards.authenticate(request)).resolves.toEqual({ ok: false, reason: 'CARD_NOT_ACTIVE' });
    expect(onUnknownCard).not.toHaveBeenCalled();
  });
});
