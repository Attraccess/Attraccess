import { Button } from '@heroui/react';
import { PlayIcon } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { NetworkRestrictedAction } from '@attraccess/application-models';
import { useNetworkRestriction } from '../../../hooks/useNetworkRestriction';
import de from './de.json';
import en from './en.json';

/**
 * The Start button of one recently used machine: icon-only on small tiles, and in rows narrower than about 18rem its
 * label is only read out. Disabled where the network does not allow starts (the widget shows why).
 */
export function RecentlyUsedStartButton({
  name,
  isIconOnly,
  isPending = false,
  onPress,
}: Readonly<{
  name: string;
  isIconOnly: boolean;
  isPending?: boolean;
  /** Left out in the gallery preview, where Start does nothing. */
  onPress?: () => void;
}>) {
  const { t } = useTranslations({ en, de });
  const { isRestricted } = useNetworkRestriction();

  return (
    <Button
      size="sm"
      variant="secondary"
      isIconOnly={isIconOnly}
      className={isIconOnly ? 'shrink-0' : 'shrink-0 @max-[18rem]:px-2'}
      aria-label={t('recently-used.startLabel', { name })}
      isPending={isPending}
      isDisabled={isRestricted(NetworkRestrictedAction.UsageStart)}
      onPress={onPress}
      data-cy="dashboard-recently-used-start"
    >
      <PlayIcon className="w-4 h-4" />
      {!isIconOnly && <span className="@max-[18rem]:sr-only">{t('recently-used.start')}</span>}
    </Button>
  );
}
