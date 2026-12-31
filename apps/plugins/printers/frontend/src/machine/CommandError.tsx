import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { usePrinterTranslations } from '../i18n';

/** Why the printer did not do what it was told. */
export function CommandError({ error, onClose }: { error: string | null; onClose: () => void }) {
  const { t } = usePrinterTranslations();
  return (
    <StatusDialog isOpen={error !== null} onClose={onClose} status="error" title={t('card.commandFailed')}>
      {error}
    </StatusDialog>
  );
}
