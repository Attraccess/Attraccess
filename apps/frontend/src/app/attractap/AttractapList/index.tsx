import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ModuleLicenseGate } from '../../../components/licenseRefusal/ModuleLicenseGate';
import { AttractapReadersPage } from './AttractapReadersPage';
import de from './de.json';
import en from './en.json';

/**
 * `/attractap/readers`. Without the `attractap` module it explains why instead, and sends none of the readers'
 * polling requests (nor starts the hardware setup or the serial console).
 */
export function AttractapList() {
  const { t } = useTranslations({ de, en });
  return (
    <ModuleLicenseGate module="attractap" title={t('page.title')}>
      <AttractapReadersPage />
    </ModuleLicenseGate>
  );
}
