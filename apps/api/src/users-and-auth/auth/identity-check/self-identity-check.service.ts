import type { SsoCredentialRecord } from '@attraccess/application-models';
import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { AUDIT_RECORDER, AuditOrigin, AuditRecorder } from '../../../audit/recorder/audit-event';
import { LicenseModuleType, LicenseService } from '../../../license/license.service';
import { isModuleAvailable } from '../../../license/module-available';
import { AuthService } from '../auth.service';
import { PasskeyService } from '../passkey/passkey.service';
import { SSOService } from '../sso/sso.service';
import { TwoFactorService } from '../two-factor.service';
import { CurrentPasswordCheckService } from './current-password-check.service';
import { failedIdentityCheckEvent } from './identity-check-audit';
import {
  SelfIdentityCheckDto,
  SelfIdentityCheckMethod,
  SelfIdentityCheckOptionsDto,
  SelfIdentityCheckProviderDto,
  SelfIdentityCheckRequirement,
} from './self-identity-check.dto';
import { PasskeyConfirmationService } from './passkey-confirmation.service';
import { SsoConfirmationService } from './sso-confirmation.service';

/** The signed-in browser that asks for a change. */
export interface IdentityCheckCaller {
  userId: number;
  sessionId: string;
  /** The browser origin, for the passkey ceremony. */
  requestOrigin: string | undefined;
  origin: AuditOrigin;
}

/**
 * Asks someone who is signed in to prove again who they are before a sensitive change of their own account. The
 * server decides which methods count: the ones this account can sign in with.
 */
@Injectable()
export class SelfIdentityCheckService {
  constructor(
    private readonly authService: AuthService,
    private readonly twoFactorService: TwoFactorService,
    private readonly passkeyService: PasskeyService,
    private readonly ssoService: SSOService,
    private readonly licenseService: LicenseService,
    private readonly passwordCheck: CurrentPasswordCheckService,
    private readonly passkeyConfirmation: PasskeyConfirmationService,
    private readonly ssoConfirmation: SsoConfirmationService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async optionsFor(userId: number, sessionId: string): Promise<SelfIdentityCheckOptionsDto> {
    const storedLink = await this.authService.findSSOAuthenticationDetail(userId);
    // Without the SSO module a linked account is an ordinary one: its password counts and the link does not. A failed
    // license check throws, so it never skips or weakens the check.
    const ssoLink =
      storedLink && (await isModuleAvailable(this.licenseService, LicenseModuleType.SSO)) ? storedLink : null;
    const [ssoProvider, hasPassword, passkeys] = await Promise.all([
      ssoLink ? this.usableProvider(ssoLink) : null,
      // An SSO user cannot sign in with a leftover local password, so it proves nothing.
      ssoLink ? false : this.authService.hasLocalPassword(userId),
      this.passkeyService.listForUser(userId),
    ]);

    const methods = [
      ...(hasPassword ? [SelfIdentityCheckMethod.PASSWORD] : []),
      ...(ssoProvider ? [SelfIdentityCheckMethod.SSO] : []),
      ...(passkeys.length > 0 ? [SelfIdentityCheckMethod.PASSKEY] : []),
    ];
    let requirement = SelfIdentityCheckRequirement.REQUIRED;
    if (methods.length === 0) {
      requirement = storedLink ? SelfIdentityCheckRequirement.NOT_REQUIRED : SelfIdentityCheckRequirement.UNAVAILABLE;
    }

    return {
      requirement,
      methods,
      twoFactorCodeRequired:
        hasPassword && (await this.twoFactorService.checkCode(userId, undefined)) !== 'not_enabled',
      isSsoUser: ssoLink !== null,
      ssoProvider,
      ssoConfirmed: ssoProvider !== null && (await this.ssoConfirmation.isConfirmed(userId, sessionId)),
    };
  }

  /** Passes when the user proved themselves, or their account has nothing left to check; otherwise 403 or 409. */
  async assertConfirmed(caller: IdentityCheckCaller, check: SelfIdentityCheckDto | undefined): Promise<void> {
    const { userId, sessionId, origin, requestOrigin } = caller;
    const { requirement, methods } = await this.optionsFor(userId, sessionId);
    if (requirement === SelfIdentityCheckRequirement.NOT_REQUIRED) return;
    if (requirement === SelfIdentityCheckRequirement.UNAVAILABLE) throw new ConflictException('NoLocalPassword');
    if (!check || !methods.includes(check.method)) throw new ForbiddenException('IdentityCheckRequired');

    switch (check.method) {
      case SelfIdentityCheckMethod.PASSWORD:
        return this.passwordCheck.run(userId, check, origin, async () => undefined);
      case SelfIdentityCheckMethod.PASSKEY:
        return this.passkeyConfirmation.assertConfirmed(
          userId,
          sessionId,
          check.passkeyResponse,
          requestOrigin,
          origin,
        );
      case SelfIdentityCheckMethod.SSO:
        if (await this.ssoConfirmation.consume(userId, sessionId)) return;
        await this.audit.record(failedIdentityCheckEvent(userId, origin, 'sso', 'invalid_credentials'));
        throw new ForbiddenException('SsoConfirmationRequired');
    }
  }

  /** The provider the account is linked to, or null when it was deleted, so that nobody can sign in there. */
  private async usableProvider(link: SsoCredentialRecord): Promise<SelfIdentityCheckProviderDto | null> {
    if (!link.providerType || !link.providerId) return null;
    const provider = await this.ssoService.getProviderByTypeAndIdWithConfiguration(link.providerType, link.providerId);
    if (!provider || !(provider.oidcConfiguration || provider.samlConfiguration)) return null;
    return { id: provider.id, type: link.providerType, name: provider.name };
  }
}
