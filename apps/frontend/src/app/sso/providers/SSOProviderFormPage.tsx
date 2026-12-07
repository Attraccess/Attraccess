import { Navigate, useParams } from 'react-router-dom';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAuth } from '../../../hooks/useAuth';
import { ModuleLicenseGate } from '../../../components/licenseRefusal/ModuleLicenseGate';
import { SSOProviderEditor } from './SSOProviderEditor';
import { SSO_PROVIDERS_LIST_PATH } from './useSSOProviderForm';
import en from './en.json';
import de from './de.json';

/**
 * `/settings/sso/providers/new` and `/settings/sso/providers/:providerId`. Without the `sso` module it explains why
 * instead, and loads no provider.
 */
export const SSOProviderFormPage = () => {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const { providerId } = useParams<{ providerId: string }>();

  // Redirect if user doesn't have permission
  if (!hasPermission('system.sso.manage')) {
    return <Navigate to="/" />;
  }

  return (
    <ModuleLicenseGate
      module="sso"
      title={providerId ? t('editProvider') : t('createNewProvider')}
      backTo={SSO_PROVIDERS_LIST_PATH}
    >
      <SSOProviderEditor />
    </ModuleLicenseGate>
  );
};
