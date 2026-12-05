// What a data table shows when its search or filters match no rows, with a button that clears them
// FEATURE: every table explains why it shows no rows
import { Button } from '@heroui/react';
import { SearchXIcon } from 'lucide-react';
import { useTranslations } from '../../i18n';
import en from './en.json';
import de from './de.json';

interface DataTableNoMatchProps {
  onClear: () => void;
  /** Names the filters as well as the search. */
  hasFilters?: boolean;
  dataCy?: string;
}

export function DataTableNoMatch({ onClear, hasFilters, dataCy }: Readonly<DataTableNoMatchProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-6" data-cy={dataCy && `${dataCy}-no-match`}>
      <SearchXIcon size={36} className="text-default-300" />
      <p className="text-sm text-default-500">{t(hasFilters ? 'noMatch.messageWithFilters' : 'noMatch.message')}</p>
      <Button size="sm" variant="secondary" onPress={onClear} data-cy={dataCy && `${dataCy}-clear-search`}>
        {t(hasFilters ? 'noMatch.clearWithFilters' : 'noMatch.clear')}
      </Button>
    </div>
  );
}
