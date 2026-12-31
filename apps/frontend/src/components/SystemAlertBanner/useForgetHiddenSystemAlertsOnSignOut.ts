import { useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { resetHiddenSystemAlerts } from './useHiddenSystemAlerts';

/**
 * Signing out does not always reload the page, so the next person in this tab must see the banner again. The same goes
 * for a user who has to set up two-factor authentication: with nothing hidden, SystemAlertIcon asks for no alerts.
 */
export function useForgetHiddenSystemAlertsOnSignOut() {
  const { isAuthenticated, needsTwoFactorSetup } = useAuth();
  const mayHide = isAuthenticated && !needsTwoFactorSetup;

  useEffect(() => {
    if (!mayHide) resetHiddenSystemAlerts();
  }, [mayHide]);
}
