import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { LicenseModuleType, LicenseService } from '../../license/license.service';
import { isModuleAvailable } from '../../license/module-available';
import { LICENSE_KEY_CHANGED_EVENT } from '../../settings/constants';
import {
  SsoPermissionResyncOutcomeEvent,
  SsoProviderDeletedEvent,
} from '../../users-and-auth/auth/sso/sso-alert-events';
import { OperationalAlertService } from '../operational-alert.service';

const ALERT_TYPE = 'sso.oidc.resync_failed';

export const ssoResyncAlertKey = (providerId: number) => `${ALERT_TYPE}:provider:${providerId}`;

/**
 * SSO OIDC session re-sync (ATT-1164): a provider whose re-syncs keep failing (token endpoint, UserInfo, network,
 * JWKS) raises an alert to `system.sso.manage` holders; a successful re-sync or deleting the provider clears it. A
 * rejected session (`revoked`, e.g. `invalid_grant`) concerns one user and is not a provider failure.
 */
@Injectable()
export class SsoResyncAlertConsumer {
  constructor(
    private readonly alerts: OperationalAlertService,
    private readonly licenseService: LicenseService,
  ) {}

  @OnEvent(SsoPermissionResyncOutcomeEvent.EVENT_NAME, { async: true, suppressErrors: true })
  async onOutcome(event: SsoPermissionResyncOutcomeEvent): Promise<void> {
    if (event.protocol.toLowerCase() !== 'oidc') return;
    const key = ssoResyncAlertKey(event.providerId);
    if (event.outcome === 'failed') {
      await this.alerts.report({
        key,
        severity: 'warning',
        title: { key: 'sso.oidc.resync_failed.title', params: { provider: event.providerName } },
        body: { key: 'sso.oidc.resync_failed.body', params: { provider: event.providerName } },
        requiredPermission: 'system.sso.manage',
        link: `/settings/sso/providers/${event.providerId}`,
        detail: event.errorCode,
      });
    } else if (event.outcome === 'updated' || event.outcome === 'unchanged') {
      await this.alerts.resolve(key);
    }
  }

  @OnEvent(SsoProviderDeletedEvent.EVENT_NAME, { async: true, suppressErrors: true })
  async onProviderDeleted(event: SsoProviderDeletedEvent): Promise<void> {
    await this.alerts.resolveEverywhere(ssoResyncAlertKey(event.providerId));
  }

  /** Without the SSO module no session is re-synced, so no success would ever clear the alert. */
  @OnEvent(LICENSE_KEY_CHANGED_EVENT, { async: true, suppressErrors: true })
  async onLicenseChanged(): Promise<void> {
    if (await isModuleAvailable(this.licenseService, LicenseModuleType.SSO)) return;
    await this.alerts.resolveAllOfType(ALERT_TYPE);
  }
}
