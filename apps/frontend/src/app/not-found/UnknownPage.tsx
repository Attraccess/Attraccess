import { useLocation } from 'react-router-dom';
import { isSwitchedOff } from '../../components/licenseRefusal/isSwitchedOff';
import { ModuleNotLicensedPage } from '../../components/licenseRefusal/ModuleNotLicensedPage';
import { SwitchedOffModule } from '../../components/licenseRefusal/SwitchedOffModule';
import { useLicenseState } from '../../components/licenseRefusal/useLicenseState';
import { moduleLicenseRefusal } from '../../components/licenseRefusal/useModuleLicense';
import { useModuleName } from '../../components/licenseRefusal/useModuleName';
import { NotFound } from './index';

/**
 * The page of a path no route matches. The pages of a plugin leave with it, so below the path of a switched-off plugin
 * module (`/reservations`, `/wago`) those who may switch it on read that instead of "Not found".
 */
export function UnknownPage({ isAuthenticated }: Readonly<{ isAuthenticated: boolean }>) {
  const module = useLocation().pathname.split('/')[1];
  const { license, isLoading } = useLicenseState();
  const moduleName = useModuleName();

  // Signed out, the license is never requested.
  if (isAuthenticated && isLoading) return null;
  const refusal = license ? moduleLicenseRefusal(license, module) : null;
  if (!refusal || !isSwitchedOff(refusal)) return <NotFound isAuthenticated={isAuthenticated} />;
  return (
    <SwitchedOffModule>
      <ModuleNotLicensedPage refusal={refusal} title={moduleName(module)} data-cy={`${module}-not-licensed`} />
    </SwitchedOffModule>
  );
}
