import { ConfigService } from '@nestjs/config';
import { TokenHashService } from '../../../encryption/token-hash.service';
import { RECOVERY_CODES_PER_USER, normalizeRecoveryCode } from './recovery-code';
import { RecoveryCodesService } from './recovery-codes.service';
import type { TwoFactorRecoveryStore } from './two-factor-recovery-store.port';

const config = (secret: string) => ({ get: () => ({ AUTH_SESSION_SECRET: secret }) }) as unknown as ConfigService;

describe('RecoveryCodesService', () => {
  const store = {
    replaceRecoveryCodes: jest.fn().mockResolvedValue(undefined),
    countUnusedRecoveryCodes: jest.fn(),
    consumeRecoveryCode: jest.fn(),
    deleteRecoveryCodes: jest.fn().mockResolvedValue(undefined),
  };
  const tokenHash = new TokenHashService(config('recovery-secret'));
  const service = new RecoveryCodesService(store as unknown as TwoFactorRecoveryStore, tokenHash);

  beforeEach(() => jest.clearAllMocks());

  it('generates ten distinct codes and hands only their hashes to the store', async () => {
    const codes = await service.generate(7);

    expect(codes).toHaveLength(RECOVERY_CODES_PER_USER);
    expect(new Set(codes).size).toBe(RECOVERY_CODES_PER_USER);
    const [userId, hashes] = store.replaceRecoveryCodes.mock.calls[0] as [number, string[]];
    expect(userId).toBe(7);
    expect(hashes).toEqual(codes.map((code) => service.hash(code)));
    for (const code of codes) {
      expect(hashes.join(' ')).not.toContain(code);
      expect(hashes.join(' ')).not.toContain(normalizeRecoveryCode(code) as string);
    }
  });

  it('hashes the same code the same way however it is typed', () => {
    expect(service.hash('abcde-fghjk')).toBe(service.hash('ABCDE FGHJK'));
    expect(service.hash('ABCDE-FGHJK')).toBe(tokenHash.hashRecoveryCode('ABCDEFGHJK'));
  });

  it('refuses to hash something that is not a recovery code', () => {
    expect(() => service.hash('not a code')).toThrow(TypeError);
  });

  it('spends a code once: the store sees the hash of the normalized input and the time', async () => {
    store.consumeRecoveryCode.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    expect(await service.consume(3, ' abcde-fghjk ')).toBe(true);
    expect(await service.consume(3, 'ABCDEFGHJK')).toBe(false);

    expect(store.consumeRecoveryCode).toHaveBeenCalledWith(3, service.hash('ABCDEFGHJK'), expect.any(Date));
  });

  it.each(['', 'short', 12, null, undefined])('does not even ask the store about %p', async (input) => {
    expect(await service.consume(3, input)).toBe(false);
    expect(store.consumeRecoveryCode).not.toHaveBeenCalled();
  });

  it('counts and deletes through the store', async () => {
    store.countUnusedRecoveryCodes.mockResolvedValue(4);

    expect(await service.count(3)).toBe(4);
    await service.deleteAll(3);
    expect(store.deleteRecoveryCodes).toHaveBeenCalledWith(3);
  });

  describe('TokenHashService.hashRecoveryCode', () => {
    it('is a key of its own: no other token hash of the same text matches it', () => {
      const text = 'ABCDEFGHJK';
      const recovery = tokenHash.hashRecoveryCode(text);

      expect(recovery).not.toBe(tokenHash.hashToken(text));
      expect(recovery).not.toBe(tokenHash.hashApiToken(text));
      expect(recovery).toBe(tokenHash.hashRecoveryCode(text));
      expect(recovery).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('depends on the secret and refuses empty input', () => {
      expect(new TokenHashService(config('other-secret')).hashRecoveryCode('ABCDEFGHJK')).not.toBe(
        tokenHash.hashRecoveryCode('ABCDEFGHJK'),
      );
      expect(() => tokenHash.hashRecoveryCode('')).toThrow(TypeError);
    });
  });
});
