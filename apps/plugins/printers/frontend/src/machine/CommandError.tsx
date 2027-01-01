import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { PrintersApiError } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { HelpLink } from '../shared/HelpLink';

/** Why the printer did not do what it was told. */
export function CommandError({ error, onClose }: { error: unknown; onClose: () => void }) {
  const { t, language } = usePrinterTranslations();
  return (
    <StatusDialog isOpen={error !== null} onClose={onClose} status="error" title={t('card.commandFailed')}>
      {error !== null && errorText(error, language)}
      {error instanceof PrintersApiError && error.help && (
        <p>
          <HelpLink url={error.help} />
        </p>
      )}
    </StatusDialog>
  );
}
