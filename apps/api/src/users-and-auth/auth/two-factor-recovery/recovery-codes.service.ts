import { Inject, Injectable } from '@nestjs/common';
import { TokenHashService } from '../../../encryption/token-hash.service';
import { generateRecoveryCode, normalizeRecoveryCode, RECOVERY_CODES_PER_USER } from './recovery-code';
import { TWO_FACTOR_RECOVERY_STORE, type TwoFactorRecoveryStore } from './two-factor-recovery-store.port';

/** Self-service recovery codes (ATT-1471): ten single-use codes per user, stored as hashes, shown once. */
@Injectable()
export class RecoveryCodesService {
  constructor(
    @Inject(TWO_FACTOR_RECOVERY_STORE) private readonly store: TwoFactorRecoveryStore,
    private readonly tokenHash: TokenHashService,
  ) {}

  /** Replaces all codes of the user and returns the new ones in plain text, the only time they exist. */
  async generate(userId: number): Promise<string[]> {
    const codes = Array.from({ length: RECOVERY_CODES_PER_USER }, () => generateRecoveryCode());
    await this.store.replaceRecoveryCodes(
      userId,
      codes.map((code) => this.hash(code)),
    );
    return codes;
  }

  count(userId: number): Promise<number> {
    return this.store.countUnusedRecoveryCodes(userId);
  }

  deleteAll(userId: number): Promise<void> {
    return this.store.deleteRecoveryCodes(userId);
  }

  /** Spends the code; false when the input is no code, unknown or already used. */
  async consume(userId: number, input: unknown): Promise<boolean> {
    const normalized = normalizeRecoveryCode(input);
    if (!normalized) return false;
    return this.store.consumeRecoveryCode(userId, this.hash(normalized), new Date());
  }

  hash(code: string): string {
    const normalized = normalizeRecoveryCode(code);
    if (!normalized) throw new TypeError('Not a recovery code');
    return this.tokenHash.hashRecoveryCode(normalized);
  }
}
