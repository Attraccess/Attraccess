import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { SettingsSection } from '../../components/SettingsSection';
import { LicenseKeys } from './LicenseKeys';
import { LicenseModules } from './LicenseModules';
import { LicenseServer } from './LicenseServer';
import en from './en.json';
import de from './de.json';

/**
 * The license keys, which of the licensed modules are in use, and the connection to the license server. Everything
 * here saves at once, so the section has no save bar.
 */
export function LicenseSection() {
  const { t } = useTranslations({ en, de });

  return (
    <SettingsSection title={t('title')} description={t('description')}>
      <div className="flex flex-col">
        <LicenseKeys />
        <LicenseModules />
        <LicenseServer />
      </div>
    </SettingsSection>
  );
}

export default LicenseSection;
