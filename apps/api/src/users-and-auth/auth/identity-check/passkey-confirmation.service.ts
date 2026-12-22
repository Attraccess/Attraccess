import {
  type AuthenticationResponseJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  generateAuthenticationOptions,
} from '@simplewebauthn/server';
import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { AUDIT_RECORDER, AuditOrigin, AuditRecorder } from '../../../audit/recorder/audit-event';
import { PASSKEY_STORE, type PasskeyStore } from '../passkey/passkey.port';
import {
  CHALLENGE_TTL_MS,
  PasskeyService,
  parseTransports,
  readChallengeFromClientData,
} from '../passkey/passkey.service';
import { SESSION_STORE, type SessionStore } from '../session-store/session-store';
import { failedIdentityCheckEvent } from './identity-check-audit';

/**
 * Lets someone who is signed in prove themselves with one of their own passkeys. It creates no session.
 *
 * Its challenges live apart from those of passkey registration and sign-in. A registration challenge counts as proof
 * that this check was passed, so a challenge issued here, before any check, must never be accepted there.
 */
@Injectable()
export class PasskeyConfirmationService {
  private readonly logger = new Logger(PasskeyConfirmationService.name);

  constructor(
    private readonly passkeys: PasskeyService,
    @Inject(PASSKEY_STORE) private readonly store: PasskeyStore,
    @Inject(SESSION_STORE) private readonly sessionStore: SessionStore,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  private key(userId: number, sessionId: string, challenge: string): string {
    return `identity-check:passkey:${userId}:${sessionId}:${challenge}`;
  }

  async createOptions(
    userId: number,
    sessionId: string,
    requestOrigin: string | undefined,
  ): Promise<PublicKeyCredentialRequestOptionsJSON> {
    const { rpID } = await this.passkeys.resolveRelyingParty(requestOrigin);
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'preferred',
      allowCredentials: (await this.passkeys.listForUser(userId)).map((passkey) => ({
        id: passkey.credentialId,
        transports: parseTransports(passkey.transports),
      })),
    });
    await this.sessionStore.putEphemeralState(
      this.key(userId, sessionId, options.challenge),
      'issued',
      Date.now() + CHALLENGE_TTL_MS,
    );
    return options;
  }

  async assertConfirmed(
    userId: number,
    sessionId: string,
    response: Record<string, unknown> | undefined,
    requestOrigin: string | undefined,
    origin: AuditOrigin,
  ): Promise<void> {
    if (
      await this.verify(userId, sessionId, response as unknown as AuthenticationResponseJSON | undefined, requestOrigin)
    )
      return;
    await this.audit.record(failedIdentityCheckEvent(userId, origin, 'passkey', 'invalid_credentials'));
    throw new ForbiddenException('PasskeyConfirmationFailed');
  }

  private async verify(
    userId: number,
    sessionId: string,
    response: AuthenticationResponseJSON | undefined,
    requestOrigin: string | undefined,
  ): Promise<boolean> {
    const clientData: unknown = response?.response?.clientDataJSON;
    if (typeof clientData !== 'string' || typeof response?.id !== 'string') return false;
    const challenge = readChallengeFromClientData(clientData);
    // Taken atomically, so an answer works once.
    if (!challenge || !(await this.sessionStore.takeLogoutState(this.key(userId, sessionId, challenge)))) return false;

    const passkey = await this.store.findByCredentialId(response.id);
    if (!passkey || passkey.userId !== userId) return false;

    const relyingParty = await this.passkeys.resolveRelyingParty(requestOrigin);
    let result: Awaited<ReturnType<PasskeyService['verifyAssertion']>>;
    try {
      result = await this.passkeys.verifyAssertion(response, passkey, challenge, relyingParty);
    } catch (error) {
      this.logger.debug(`Passkey confirmation of user ${userId} rejected: ${(error as Error).message}`);
      return false;
    }
    if (!result.verified) return false;
    await this.passkeys.recordUse(passkey.id, result);
    return true;
  }
}
