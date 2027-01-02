import { useModuleLicense } from '../components/licenseRefusal/useModuleLicense';

/**
 * Whether "log out everywhere" is offered (desktop menu, mobile sheet, kiosk): it is the central logout at the SSO
 * provider, so without the `sso` module there is no such action.
 */
export function useOffersCentralLogout(): boolean {
  const { status } = useModuleLicense('sso');
  return status === 'licensed' || status === 'unknown';
}
