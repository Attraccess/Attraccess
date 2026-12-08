import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ModuleNotLicensedPage } from '../../../../components/licenseRefusal/ModuleNotLicensedPage';
import { useModuleLicense } from '../../../../components/licenseRefusal/useModuleLicense';
import { SettingsSection } from '../../components/SettingsSection';
import { ReaderSecurityKeys } from './ReaderSecurityKeys';
import de from './de.json';
import en from './en.json';

/**
 * The reader security section. Every key endpoint is licensed: without the `attractap` module the section explains
 * why, instead of offering a retry that can never succeed, and reads no key.
 */
export function ReaderSecuritySection() {
  const { t } = useTranslations({ en, de });
  const { status, refusal } = useModuleLicense('attractap');
  // While the license loads the frame stays, empty, like the other settings sections.
  if (status === 'loading' || refusal) {
    return (
      <SettingsSection title={t('title')} description={t('description')}>
        {refusal && <ModuleNotLicensedPage refusal={refusal} data-cy="reader-security-not-licensed" />}
      </SettingsSection>
    );
  }
  return <ReaderSecurityKeys />;
}
