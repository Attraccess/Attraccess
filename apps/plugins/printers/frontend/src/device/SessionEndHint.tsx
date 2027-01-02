import { Link } from '@heroui/react';
import { usePrinterTranslations } from '../i18n';

/** People forget to end their session: ending it with the print is a flow, not a printer setting. */
export function SessionEndHint() {
  const { t } = usePrinterTranslations();
  return (
    <p className="pr:text-sm pr:text-muted" data-cy="printers-session-end-hint">
      {t('sessionEnd.text')}{' '}
      <Link href={t('sessionEnd.docsUrl')} target="_blank" rel="noreferrer">
        {t('sessionEnd.docs')}
        <Link.Icon />
      </Link>
    </p>
  );
}
