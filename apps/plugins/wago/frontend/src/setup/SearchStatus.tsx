import { Spinner } from '@heroui/react';
import { useWagoTranslations } from '../i18n';

interface SearchStatusProps {
  searching: boolean;
  /** How many controllers a finished search found. */
  found: number | null;
}

export function SearchStatus({ searching, found }: SearchStatusProps) {
  const { t } = useWagoTranslations();
  if (searching)
    return (
      <>
        <Spinner size="sm" aria-hidden />
        {t('setup.find.searching')}
      </>
    );
  if (found === null) return null;
  if (found === 0) return t('setup.none.title');
  return found === 1 ? t('setup.find.found.one') : t('setup.find.found.many', { count: found });
}
