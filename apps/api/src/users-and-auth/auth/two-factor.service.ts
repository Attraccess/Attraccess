import type { TotpCredentialRecord } from '@attraccess/application-models';

import { Inject, Injectable, Logger, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { identityAuditEvent } from '../../audit/policies/identity';
import { AUDIT_RECORDER, AuditOrigin, AuditRecorder } from '../../audit/recorder/audit-event';

import { EncryptionService } from '../../encryption/encryption.service';

import { MetricsService } from '../../metrics/metrics.service';

import { SettingsService } from '../../settings/settings.service';

import { SETTINGS_ROWS, SettingsRows } from '../../settings/settings-rows.port';

import { TOTP_STORE, TotpStore } from './credentials/credential-store.port';
import { normalizeRecoveryCode } from './two-factor-recovery/recovery-code';

import { TwoFactorPolicy } from './two-factor.dto';

import { isPrivilegedPermissionSet } from './privileged-permissions';
import { RecoveryCodesService } from './two-factor-recovery/recovery-codes.service';
import { RecoveryNoticesService } from './two-factor-recovery/recovery-notices.service';
import {
  TWO_FACTOR_RECOVERY_STORE,
  type TwoFactorRecoveryStore,
} from './two-factor-recovery/two-factor-recovery-store.port';
import { SessionService } from './session.service';

import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';

/** The account a two-factor operation is about. Request principals and stored accounts both fit. */
export interface TwoFactorUser {
  id: number;
  username: string;
  email?: string | null;
}

@Injectable()
export class TwoFactorService {
  constructor(
    @Inject(TOTP_STORE) protected readonly totpStore: TotpStore,
    @Inject(SETTINGS_ROWS) protected readonly settingRows: SettingsRows,
    protected readonly settingsService: SettingsService,
    protected readonly encryptionService: EncryptionService,
    protected readonly metricsService: MetricsService,
    @Inject(AUDIT_RECORDER) protected readonly audit: AuditRecorder,
    @Inject(TWO_FACTOR_RECOVERY_STORE) protected readonly recoveryStore: TwoFactorRecoveryStore,
    protected readonly recoveryCodes: RecoveryCodesService,
    protected readonly recoveryNotices: RecoveryNoticesService,
    protected readonly sessionService: SessionService,
  ) {}

  protected readonly logger = new Logger(TwoFactorService.name);

  protected readonly policyParent = 'auth';

  protected readonly policyKey = 'two_factor_policy';

  protected otplibPromise: Promise<typeof import('otplib')> | null = null;

  protected async resolveIssuer(): Promise<string> {
    const appUrl = await this.settingsService.getUrl();
    if (!appUrl) {
      return 'Attraccess';
    }

    try {
      const url = new URL(appUrl);
      return `Attraccess (${url.hostname})`;
    } catch (error) {
      this.logger.warn('Failed to parse backend URL for 2FA issuer', error as Error);
      return 'Attraccess';
    }
  }

  /** What the session gate needs on every request: a required setup, or an open recovery. */
  async getGateStatus(
    user: TwoFactorUser,
  ): Promise<{ enabled: boolean; required: boolean; policy: TwoFactorPolicy; recoveryRequired: boolean }> {
    const [policy, detail, state] = await Promise.all([
      this.getPolicy(),
      this.getTwoFactorDetail(user.id),
      this.recoveryStore.getUserState(user.id),
    ]);
    const enabled = !!detail?.enabledAt;

    return {
      enabled,
      policy,
      required: this.isPolicyRequiredForUser(policy, user),
      // An administrator's recovery code was redeemed: only a new authenticator app ends the restriction.
      recoveryRequired: enabled && state.recoveryPending,
    };
  }

  /** Whether an administrator's recovery code was redeemed and the new authenticator app is still to be confirmed. */
  async isRecoveryPending(userId: number): Promise<boolean> {
    return (await this.recoveryStore.getUserState(userId)).recoveryPending;
  }

  async getStatus(user: TwoFactorUser): Promise<{
    enabled: boolean;
    required: boolean;
    policy: TwoFactorPolicy;
    recoveryRequired: boolean;
    recoveryCodesRemaining: number;
  }> {
    const [gate, recoveryCodesRemaining] = await Promise.all([
      this.getGateStatus(user),
      this.recoveryCodes.count(user.id),
    ]);
    return { ...gate, recoveryCodesRemaining };
  }

  /**
   * Checks the second factor of a password sign-in: the authenticator code, or a recovery code. A self-service code
   * is spent and the user is told; an admin-issued code is spent, ends every session of the user and leaves the
   * account in recovery until a new authenticator app is confirmed.
   */
  async assertTwoFactorForLogin(
    user: TwoFactorUser,
    code: string | undefined,
    recoveryCode?: string,
    origin?: AuditOrigin,
  ): Promise<void> {
    // Only validate a code if the user has already enabled 2FA.
    // Policy enforcement for users without 2FA happens at the session layer.
    const detail = await this.getTwoFactorDetail(user.id);
    const enabled = !!detail?.enabledAt && !!detail?.encryptedSecret;

    if (!enabled) {
      return;
    }

    if (recoveryCode) {
      await this.redeemRecoveryCode(user, detail, recoveryCode, origin);
      return;
    }

    if (!code) {
      throw new UnauthorizedException('TwoFactorRequired');
    }

    const secret = detail ? this.resolveTotpSecret(detail) : null;
    if (!secret || !(await this.isCodeValid(secret, code))) {
      throw new UnauthorizedException('TwoFactorInvalidCode');
    }
    await this.endAbandonedRecovery(user.id, detail);
  }

  /**
   * Checks the authenticator code of someone who is signed in already and proves themselves again. Unlike a sign-in
   * it takes no recovery code and changes nothing.
   */
  async checkCode(userId: number, code: string | undefined): Promise<'not_enabled' | 'missing' | 'invalid' | 'valid'> {
    const detail = await this.getTwoFactorDetail(userId);
    if (!detail?.enabledAt || !detail.encryptedSecret) return 'not_enabled';
    if (!code?.trim()) return 'missing';
    if (!/^\d{6}$/.test(this.normalizeCode(code))) return 'invalid';
    const secret = this.resolveTotpSecret(detail);
    return secret && (await this.isCodeValid(secret, code)) ? 'valid' : 'invalid';
  }

  /**
   * A sign-in with the old authenticator app or a self-service recovery code during an open administrator recovery
   * ends that recovery: the old app stays, and every session ends, the recovery session too. So only the session the
   * administrator's code opened (or one opened with a passkey, a strong factor of its own) may set up the new app
   * (ATT-1471); without this a later sign-in with a single leaked recovery code could replace the authenticator app.
   */
  private async endAbandonedRecovery(userId: number, detail: TotpCredentialRecord): Promise<void> {
    if (!(await this.recoveryStore.getUserState(userId)).recoveryPending) return;
    await this.recoveryStore.setRecoveryPending(userId, false);
    if (detail.pendingEncryptedSecret) await this.totpStore.savePendingSecret(detail.id, null);
    await this.sessionService.revokeAllUserSessions(userId);
    this.logger.log(`Ended the open two-factor recovery of user ${userId}: they signed in with their old factor`);
  }

  private async redeemRecoveryCode(
    user: TwoFactorUser,
    detail: TotpCredentialRecord,
    input: string,
    origin?: AuditOrigin,
  ): Promise<void> {
    const loginOrigin: AuditOrigin = origin ?? { actor: { id: user.id, authenticationMethod: 'session' } };
    if (await this.recoveryCodes.consume(user.id, input)) {
      this.metricsService.auth2faUsageTotal.inc({ action: 'recovery_code' });
      await this.audit.record(identityAuditEvent('two_factor_recovery_code_used', loginOrigin, { id: user.id }));
      await this.endAbandonedRecovery(user.id, detail);
      const remaining = await this.recoveryCodes.count(user.id);
      this.inBackground(`the recovery code notice to user ${user.id}`, () =>
        this.recoveryNotices.recoveryCodeUsed(user.id, remaining),
      );
      return;
    }

    const normalized = normalizeRecoveryCode(input);
    if (normalized) {
      const hash = this.recoveryCodes.hash(normalized);
      const adminCode = await this.recoveryStore.findActiveAdminCode(user.id, new Date());
      if (adminCode && (await this.recoveryStore.consumeAdminCode(user.id, hash, new Date()))) {
        await this.recoveryStore.setRecoveryPending(user.id, true);
        // Whatever signed in before this moment must not survive into the recovery.
        await this.sessionService.revokeAllUserSessions(user.id);
        this.metricsService.auth2faUsageTotal.inc({ action: 'admin_recovery_code' });
        // A code the server CLI issued has no mail or push stack: the user hears about it now.
        if (adminCode.issuerId === null) {
          this.inBackground(`the reset notice to user ${user.id}`, () =>
            this.recoveryNotices.userWasReset(user.id, null, adminCode.issuedAt),
          );
        }
        return;
      }
    }
    throw new UnauthorizedException('TwoFactorInvalidCode');
  }

  protected async getTwoFactorDetail(userId: number): Promise<TotpCredentialRecord | null> {
    return this.totpStore.find(userId);
  }

  /**
   * Returns the TOTP secret for verification. Assumes stored values are already
   * encrypted (see migration EncryptSensitiveData).
   */
  protected resolveTotpSecret(detail: TotpCredentialRecord): string | null {
    if (!detail.encryptedSecret) {
      return null;
    }
    return this.encryptionService.decryptIfEncrypted(detail.encryptedSecret) ?? detail.encryptedSecret;
  }

  protected async isCodeValid(secret: string, code: string): Promise<boolean> {
    const trimmed = this.normalizeCode(code);
    // otplib throws on anything but six digits; to the caller that is a wrong code like any other.
    if (!/^\d{6}$/.test(trimmed)) return false;
    const { verify } = await this.loadOtplib();
    const result = await verify({
      secret,
      token: trimmed,
      strategy: 'totp',
      epochTolerance: 30,
    });
    return typeof result === 'boolean' ? result : result.valid;
  }

  protected async loadOtplib(): Promise<typeof import('otplib')> {
    if (!this.otplibPromise) {
      this.otplibPromise = import('otplib');
    }
    return this.otplibPromise;
  }

  protected normalizeCode(code: string): string {
    return (code ?? '').replace(/\s+/g, '');
  }

  async getPolicy(): Promise<TwoFactorPolicy> {
    const value = await this.settingRows.findValue(this.policyParent, this.policyKey);

    if (value && Object.values(TwoFactorPolicy).includes(value as TwoFactorPolicy)) {
      return value as TwoFactorPolicy;
    }

    return TwoFactorPolicy.OPTIONAL;
  }

  async setPolicy(policy: TwoFactorPolicy, origin: AuditOrigin): Promise<void> {
    const before = await this.getPolicy();
    await this.settingRows.upsertValue(this.policyParent, this.policyKey, policy);
    if (before === policy) return;
    await this.audit.record(
      identityAuditEvent(
        'two_factor_policy_updated',
        origin,
        { type: 'identity.two_factor_policy', id: null },
        { before: JSON.stringify({ twoFactorPolicy: before }), after: JSON.stringify({ twoFactorPolicy: policy }) },
      ),
    );
  }

  protected isPolicyRequiredForUser(policy: TwoFactorPolicy, user: TwoFactorUser): boolean {
    if (policy === TwoFactorPolicy.REQUIRED_FOR_ALL) {
      return true;
    }

    if (policy === TwoFactorPolicy.REQUIRED_FOR_PRIVILEGED) {
      return this.isPrivilegedUser(user);
    }

    return false;
  }

  protected isPrivilegedUser(user: TwoFactorUser): boolean {
    const effectivePerms = (user as AuthenticatedUser).effectivePermissions;
    if (!effectivePerms) {
      this.logger.warn(
        `isPrivilegedUser: effectivePermissions missing for user ${user.id} — treating as not privileged`,
      );
      return false;
    }
    // privileged = holds any permission outside the basic resources.* namespace
    // (avoids coupling to seed-data assumptions about which permissions the default role carries)
    return isPrivilegedPermissionSet(effectivePerms);
  }

  async createSetup(user: TwoFactorUser, origin: AuditOrigin): Promise<{ secret: string; otpauthUrl: string }> {
    const existing = await this.getTwoFactorDetail(user.id);
    const recovering = !!existing?.enabledAt && (await this.recoveryStore.getUserState(user.id)).recoveryPending;
    if (existing?.enabledAt && !recovering) {
      throw new BadRequestException('TwoFactorAlreadyEnabled');
    }

    const { generateSecret, generateURI } = await this.loadOtplib();
    const issuer = await this.resolveIssuer();
    const secret = generateSecret();
    const encryptedSecret = this.encryptionService.encrypt(secret);
    const accountName = user.email ?? user.username;
    const otpauthUrl = generateURI({
      secret,
      label: accountName,
      issuer,
      strategy: 'totp',
    });

    if (recovering && existing) {
      // The old authenticator app keeps working until the new one is confirmed.
      await this.totpStore.savePendingSecret(existing.id, encryptedSecret);
    } else {
      await this.totpStore.saveSetup(user.id, encryptedSecret);
    }

    this.metricsService.auth2faUsageTotal.inc({ action: 'setup' });
    await this.audit.record(identityAuditEvent('two_factor_setup_started', origin, { id: user.id }));
    return { secret, otpauthUrl };
  }

  /** Confirms the pending authenticator app. Returns the recovery codes, shown once, and whether this ended a recovery. */
  async enable(
    user: TwoFactorUser,
    code: string,
    origin: AuditOrigin,
  ): Promise<{ recoveryCodes: string[]; recoveryCompleted: boolean }> {
    const detail = await this.getTwoFactorDetail(user.id);
    if (!detail?.encryptedSecret) {
      throw new BadRequestException('TwoFactorNotInitialized');
    }
    const recovering = !!detail.enabledAt && (await this.recoveryStore.getUserState(user.id)).recoveryPending;
    if (detail.enabledAt && !recovering) {
      throw new BadRequestException('TwoFactorAlreadyEnabled');
    }
    if (recovering && !detail.pendingEncryptedSecret) {
      throw new BadRequestException('TwoFactorNotInitialized');
    }

    const stored = recovering ? (detail.pendingEncryptedSecret as string) : detail.encryptedSecret;
    const secret = this.encryptionService.decryptIfEncrypted(stored) ?? stored;
    if (!secret || !(await this.isCodeValid(secret, code))) {
      throw new UnauthorizedException('TwoFactorInvalidCode');
    }

    if (recovering) {
      await this.totpStore.replaceSecret(detail.id, stored, new Date());
    } else {
      await this.totpStore.markEnabled(detail.id, new Date());
    }
    this.metricsService.auth2faUsageTotal.inc({ action: 'enable' });
    await this.audit.record(identityAuditEvent('two_factor_enabled', origin, { id: user.id }));
    // A new authenticator app comes with a fresh set of recovery codes; the old ones belonged to the old app.
    const recoveryCodes = await this.recoveryCodes.generate(user.id);
    await this.audit.record(identityAuditEvent('two_factor_recovery_codes_generated', origin, { id: user.id }));

    if (recovering) {
      await this.recoveryStore.setRecoveryPending(user.id, false);
      // Every session ends, this one too: the user signs in again with the new authenticator app.
      await this.sessionService.revokeAllUserSessions(user.id);
      await this.audit.record(identityAuditEvent('two_factor_recovery_completed', origin, { id: user.id }));
      this.inBackground(`the recovery completed notice to user ${user.id}`, () =>
        this.recoveryNotices.recoveryCompleted(user.id),
      );
    }
    return { recoveryCodes, recoveryCompleted: recovering };
  }

  /** Security notices never fail or hold back the sign-in or setup they report on: they are sent after the response. */
  private inBackground(what: string, send: () => Promise<void>): void {
    void send().catch((error: Error) => this.logger.error(`Failed to send ${what}: ${error.message}`));
  }

  /** Replaces all recovery codes; needs a current authenticator code. */
  async regenerateRecoveryCodes(user: TwoFactorUser, code: string, origin: AuditOrigin): Promise<string[]> {
    const detail = await this.getTwoFactorDetail(user.id);
    if (!detail?.encryptedSecret || !detail.enabledAt) {
      throw new BadRequestException('TwoFactorNotEnabled');
    }
    const secret = this.resolveTotpSecret(detail);
    if (!secret || !(await this.isCodeValid(secret, code))) {
      throw new UnauthorizedException('TwoFactorInvalidCode');
    }
    const recoveryCodes = await this.recoveryCodes.generate(user.id);
    await this.audit.record(identityAuditEvent('two_factor_recovery_codes_generated', origin, { id: user.id }));
    return recoveryCodes;
  }

  async disable(user: TwoFactorUser, code: string, origin: AuditOrigin): Promise<void> {
    const detail = await this.getTwoFactorDetail(user.id);
    if (!detail?.encryptedSecret || !detail.enabledAt) {
      throw new BadRequestException('TwoFactorNotEnabled');
    }

    const secret = this.resolveTotpSecret(detail);
    if (!secret || !(await this.isCodeValid(secret, code))) {
      throw new UnauthorizedException('TwoFactorInvalidCode');
    }

    await this.totpStore.remove(detail.id);
    await this.recoveryCodes.deleteAll(user.id);
    await this.recoveryStore.setRecoveryPending(user.id, false);
    this.metricsService.auth2faUsageTotal.inc({ action: 'disable' });
    await this.audit.record(identityAuditEvent('two_factor_disabled', origin, { id: user.id }));
  }
}
