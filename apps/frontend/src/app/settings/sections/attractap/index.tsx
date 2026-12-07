import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ModuleNotLicensedPage } from '../../../../components/licenseRefusal/ModuleNotLicensedPage';
import { useModuleLicense } from '../../../../components/licenseRefusal/useModuleLicense';
import { SettingsSection } from '../../components/SettingsSection';
import { CardWriterSettings } from './CardWriterSettings';
import de from './de.json';
import en from './en.json';

/**
 * The Attractap settings section. Its settings and the reader list are licensed: without the `attractap` module the
 * section explains why instead, and reads neither.
 */
export function AttractapSection() {
  const { t } = useTranslations({ en, de });
  const { status, refusal } = useModuleLicense('attractap');
  // While the license loads the frame stays, empty, like the other settings sections.
  if (status === 'loading' || refusal) {
    return (
      <SettingsSection title={t('title')} description={t('description')}>
        {refusal && <ModuleNotLicensedPage refusal={refusal} data-cy="attractap-settings-not-licensed" />}
      </SettingsSection>
    );
  }
  return <CardWriterSettings />;
}
