import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { usePrinterTranslations } from '../i18n';
import { errorText } from './errorText';

/** Above content that is still shown although reading it again failed. */
export function RefreshNotice({ error }: { error: unknown }) {
  const { t, language } = usePrinterTranslations();
  if (!error) return null;
  return (
    <StatusAlert status="warning" title={t('common.notUpdated')} data-cy="printers-not-updated">
      {errorText(error, language)}
    </StatusAlert>
  );
}
