import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { RotateCcwIcon } from 'lucide-react';
import de from './de.json';
import en from './en.json';

interface ResetFiltersButtonProps {
  /** Without its text, where the bar has little room. */
  isIconOnly: boolean;
  onPress: () => void;
}

export function ResetFiltersButton(props: Readonly<ResetFiltersButtonProps>) {
  const { t } = useTranslations({ de, en });

  return (
    <Button
      variant="ghost"
      className="shrink-0"
      isIconOnly={props.isIconOnly}
      aria-label={t('reset')}
      onPress={props.onPress}
      data-cy="statistics-reset"
    >
      {props.isIconOnly ? <RotateCcwIcon className="size-4" aria-hidden /> : t('reset')}
    </Button>
  );
}
