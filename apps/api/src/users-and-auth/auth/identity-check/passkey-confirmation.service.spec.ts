import { ForbiddenException } from '@nestjs/common';
import { InMemoryEphemeralState } from './ephemeral-state.test-fixture';
import { PasskeyConfirmationService } from './passkey-confirmation.service';

describe('PasskeyConfirmationService', () => {
  const origin = { actor: { id: 7, authenticationMethod: 'session' as const }, request: {} };
  const APP = 'https://app.example';
  const passkey = { id: 3, userId: 7, credentialId: 'credential-7', transports: 'internal' };
  const passkeys = {
    resolveRelyingParty: jest.fn(),
    listForUser: jest.fn(),
    verifyAssertion: jest.fn(),
    recordUse: jest.fn(),
  };
  const store = { findByCredentialId: jest.fn() };
  const audit = { record: jest.fn() };
  let state: InMemoryEphemeralState;
  let service: PasskeyConfirmationService;

  beforeEach(() => {
    jest.resetAllMocks();
    state = new InMemoryEphemeralState();
    passkeys.resolveRelyingParty.mockResolvedValue({ rpID: 'app.example', origin: APP });
    passkeys.listForUser.mockResolvedValue([passkey]);
    passkeys.verifyAssertion.mockResolvedValue({ verified: true });
    store.findByCredentialId.mockResolvedValue(passkey);
    service = new PasskeyConfirmationService(passkeys as never, store as never, state as never, audit as never);
  });
  afterEach(() => jest.useRealTimers());

  const answer = (challenge: string) => ({
    id: 'credential-7',
    response: { clientDataJSON: Buffer.from(JSON.stringify({ challenge })).toString('base64url') },
  });
  const confirm = (response: Record<string, unknown> | undefined, userId = 7, sessionId = 'session-1') =>
    service.assertConfirmed(userId, sessionId, response, APP, origin);
  const refused = async (attempt: Promise<void>) => {
    await expect(attempt).rejects.toThrow(new ForbiddenException('PasskeyConfirmationFailed'));
    expect(passkeys.recordUse).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'identity.identity_check',
        outcome: 'failed',
        details: { method: 'passkey', reason: 'invalid_credentials' },
      }),
    );
  };

  it("offers only the user's own passkeys and accepts the answer once", async () => {
    const options = await service.createOptions(7, 'session-1', APP);
    expect(options.allowCredentials).toEqual([{ id: 'credential-7', type: 'public-key', transports: ['internal'] }]);

    await confirm(answer(options.challenge));
    expect(passkeys.recordUse).toHaveBeenCalledTimes(1);
    expect(audit.record).not.toHaveBeenCalled();

    passkeys.recordUse.mockClear();
    await refused(confirm(answer(options.challenge)));
  });

  it("refuses someone else's passkey and an unknown one", async () => {
    for (const found of [{ ...passkey, userId: 8 }, null]) {
      store.findByCredentialId.mockResolvedValue(found);
      const { challenge } = await service.createOptions(7, 'session-1', APP);
      await refused(confirm(answer(challenge)));
    }
    expect(passkeys.verifyAssertion).not.toHaveBeenCalled();
  });

  it('binds the challenge to the user and the session', async () => {
    const { challenge } = await service.createOptions(7, 'session-1', APP);
    await refused(confirm(answer(challenge), 7, 'session-2'));
    await refused(confirm(answer(challenge), 8, 'session-1'));
    await refused(confirm(answer('never-issued')));
  });

  it('refuses an expired challenge', async () => {
    const { challenge } = await service.createOptions(7, 'session-1', APP);
    jest.useFakeTimers({ now: Date.now() + 60 * 60 * 1000 });
    await refused(confirm(answer(challenge)));
  });

  it('refuses an answer that does not verify, and malformed ones', async () => {
    passkeys.verifyAssertion.mockResolvedValueOnce({ verified: false }).mockRejectedValueOnce(new Error('bad origin'));
    for (let i = 0; i < 2; i++) {
      const { challenge } = await service.createOptions(7, 'session-1', APP);
      await refused(confirm(answer(challenge)));
    }
    for (const malformed of [
      undefined,
      {},
      { id: 'x', response: {} },
      { id: 'x', response: { clientDataJSON: '!' } },
    ]) {
      await refused(confirm(malformed));
    }
  });
});
