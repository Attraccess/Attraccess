import {
  SsoPermissionResyncOutcomeEvent,
  SsoProviderDeletedEvent,
} from '../../users-and-auth/auth/sso/sso-alert-events';
import type { OperationalAlertService } from '../operational-alert.service';
import { SsoResyncAlertConsumer } from './sso-resync-alert.consumer';

describe('SsoResyncAlertConsumer', () => {
  const alerts = { report: jest.fn(), resolve: jest.fn(), resolveEverywhere: jest.fn() };
  const consumer = new SsoResyncAlertConsumer(alerts as unknown as OperationalAlertService);

  beforeEach(() => jest.clearAllMocks());

  it('reports a failed OIDC re-sync of the provider to system.sso.manage holders', async () => {
    await consumer.onOutcome(
      new SsoPermissionResyncOutcomeEvent('oidc', 12, 'Keycloak', 'failed', 'HTTP 401 (invalid_client)'),
    );

    expect(alerts.report).toHaveBeenCalledWith({
      key: 'sso.oidc.resync_failed:provider:12',
      severity: 'warning',
      title: { key: 'sso.oidc.resync_failed.title', params: { provider: 'Keycloak' } },
      body: { key: 'sso.oidc.resync_failed.body', params: { provider: 'Keycloak' } },
      requiredPermission: 'system.sso.manage',
      link: '/settings/sso/providers/12',
      detail: 'HTTP 401 (invalid_client)',
    });
  });

  it.each(['updated', 'unchanged'] as const)('resolves on a %s re-sync', async (outcome) => {
    await consumer.onOutcome(new SsoPermissionResyncOutcomeEvent('oidc', 12, 'Keycloak', outcome));

    expect(alerts.resolve).toHaveBeenCalledWith('sso.oidc.resync_failed:provider:12');
    expect(alerts.report).not.toHaveBeenCalled();
  });

  it('ignores a revoked session (invalid_grant) and other protocols', async () => {
    await consumer.onOutcome(new SsoPermissionResyncOutcomeEvent('oidc', 12, 'Keycloak', 'revoked'));
    await consumer.onOutcome(new SsoPermissionResyncOutcomeEvent('saml', 3, 'ADFS', 'failed', 'HTTP 500'));

    expect(alerts.report).not.toHaveBeenCalled();
    expect(alerts.resolve).not.toHaveBeenCalled();
  });

  it('closes the alert when the provider is deleted', async () => {
    await consumer.onProviderDeleted(new SsoProviderDeletedEvent(12));

    expect(alerts.resolveEverywhere).toHaveBeenCalledWith('sso.oidc.resync_failed:provider:12');
  });
});
