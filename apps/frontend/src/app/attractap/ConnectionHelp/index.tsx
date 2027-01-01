import { ModuleLicenseGate } from '../../../components/licenseRefusal/ModuleLicenseGate';
import { ConnectionHelp } from './ConnectionHelp';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

/** `/attractap/connection-help`. Without the `attractap` module it explains why instead. */
export function ConnectionHelpPage() {
  const { t } = useConnectionHelpTranslations();
  return (
    <ModuleLicenseGate module="attractap" title={t('title')} backTo="/attractap/readers">
      <ConnectionHelp />
    </ModuleLicenseGate>
  );
}
