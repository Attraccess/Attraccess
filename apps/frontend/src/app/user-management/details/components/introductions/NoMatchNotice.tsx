import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { StatusFilter } from './accessModel';
import en from './en.json';
import de from './de.json';

interface NoMatchNoticeProps {
  search: string;
  status: StatusFilter;
  onClear: () => void;
}

/** Says whether the search, the status filter or both hide every entry, and clears them. */
export function NoMatchNotice({ search, status, onClear }: Readonly<NoMatchNoticeProps>) {
  const { t } = useTranslations({ en, de });
  let reason = 'status';
  if (search) reason = status === 'all' ? 'search' : 'searchAndStatus';

  return (
    <div className="flex flex-col items-center gap-2 py-6" data-cy="user-access-no-match">
      <p className="text-sm text-muted">{t(`noMatch.${reason}`)}</p>
      <Button variant="secondary" size="sm" onPress={onClear}>
        {t('noMatch.clear')}
      </Button>
    </div>
  );
}
