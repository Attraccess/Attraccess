import { useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { resetHiddenSystemAlerts } from './useHiddenSystemAlerts';

/**
 * Signing out does not always reload the page, so the next person in this tab must see the banner again, even if
 * another tab switched the account and this one never saw a signed-out state. The same goes for a user who has to set up
 * two-factor authentication: with nothing hidden, SystemAlertIcon asks for no alerts.
 */
export function useForgetHiddenSystemAlertsOnSignOut() {
  const { user, isAuthenticated, needsTwoFactorSetup } = useAuth();
  const viewerId = isAuthenticated && !needsTwoFactorSetup ? user?.id : undefined;

  useEffect(() => {
    resetHiddenSystemAlerts();
  }, [viewerId]);
}
