import { SsoProvider, useGetAllSsoProviders } from '@attraccess/react-query-client';
import { useModuleLicense } from '../../components/licenseRefusal/useModuleLicense';

/** SSO providers, only fetched when the license includes the sso module. */
export function useSsoProviders(): SsoProvider[] | undefined {
  const { status } = useModuleLicense('sso');
  const { data: ssoProviders } = useGetAllSsoProviders({}, undefined, {
    enabled: status === 'licensed',
  });
  return ssoProviders;
}
