import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  SsoPermissionResyncOutcomeEvent,
  SsoProviderDeletedEvent,
} from '../../users-and-auth/auth/sso/sso-alert-events';
import { OperationalAlertService } from '../operational-alert.service';

export const ssoResyncAlertKey = (providerId: number) => `sso.oidc.resync_failed:provider:${providerId}`;

/**
 * SSO OIDC session re-sync (ATT-1164): a provider whose re-syncs keep failing (token endpoint, UserInfo, network,
 * JWKS) raises an alert to `system.sso.manage` holders; a successful re-sync or deleting the provider clears it. A
 * rejected session (`revoked`, e.g. `invalid_grant`) concerns one user and is not a provider failure.
 */
@Injectable()
export class SsoResyncAlertConsumer {
  constructor(private readonly alerts: OperationalAlertService) {}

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
}
