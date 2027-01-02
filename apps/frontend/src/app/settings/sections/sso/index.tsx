import { Navigate, useNavigate } from 'react-router-dom';
import { PlusIcon } from 'lucide-react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ModuleLicenseGate } from '../../../../components/licenseRefusal/ModuleLicenseGate';
import { isSwitchedOff } from '../../../../components/licenseRefusal/isSwitchedOff';
import { SwitchedOffModule } from '../../../../components/licenseRefusal/SwitchedOffModule';
import { useModuleLicense } from '../../../../components/licenseRefusal/useModuleLicense';
import { SettingsSection } from '../../components/SettingsSection';
import { SSOProvidersList } from '../../../sso/providers/SSOProvidersList';
import { useAuth } from '../../../../hooks/useAuth';
import en from './en.json';
import de from './de.json';

/**
 * Single sign-on. The provider list and its per-provider form are unchanged — each provider is its
 * own resource with its own editor, so this section has no fields of its own and therefore no save
 * bar. Without the `sso` module it explains why instead of listing the providers.
 */
export function SsoSection() {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const { status, refusal } = useModuleLicense('sso');

  // Belt and braces with the route guard: the rail hides the section, but a typed URL should not
  // reach the list either.
  if (!hasPermission('system.sso.manage')) {
    return <Navigate to="/" replace />;
  }

  // Not even the heading before the license is known: it would flash before the "Not found" page.
  if (status === 'loading') return null;

  const section = (
    <SettingsSection title={t('title')} description={t('description')}>
      <ModuleLicenseGate module="sso">
        <div className="flex flex-col gap-4">
          <div className="flex">
            <Button
              variant="primary"
              size="sm"
              onPress={() => navigate('/settings/sso/providers/new')}
              data-cy="sso-providers-page-header-add-new-provider-button"
            >
              <PlusIcon size={16} />
              {t('actions.addNew')}
            </Button>
          </div>

          <SSOProvidersList />
        </div>
      </ModuleLicenseGate>
    </SettingsSection>
  );
  // The whole section, not only its content: its heading would tell that it exists.
  return isSwitchedOff(refusal) ? <SwitchedOffModule>{section}</SwitchedOffModule> : section;
}

export default SsoSection;
