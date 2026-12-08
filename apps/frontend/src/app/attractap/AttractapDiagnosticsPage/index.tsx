import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ModuleLicenseGate } from '../../../components/licenseRefusal/ModuleLicenseGate';
import { ReaderDiagnostics } from './ReaderDiagnostics';
import de from './de.json';
import en from './en.json';

export { retryReaderLookup } from './ReaderDiagnostics';

/** `/attractap/readers/:readerId/diagnostics`. Without the `attractap` module it explains why instead. */
export function AttractapDiagnosticsPage() {
  const { t } = useTranslations({ de, en });
  return (
    <ModuleLicenseGate module="attractap" title={t('title')} backTo="/attractap/readers">
      <ReaderDiagnostics />
    </ModuleLicenseGate>
  );
}
