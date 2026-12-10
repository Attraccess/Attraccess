import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { OperatingDurationCard } from '../OperatingDurationCard';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';
import { useMonthlyUsage } from './useMonthlyUsage';

export function UsageBody({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const { sessions } = useMonthlyUsage(resourceId);
  return (
    <div className="flex flex-col gap-4">
      <dl className="flex justify-between gap-3 text-sm">
        <dt>{t('usage.thisMonth')}</dt>
        <dd className="font-medium tabular-nums">{sessions ?? '–'}</dd>
      </dl>
      <OperatingDurationCard resourceId={resourceId} headerless />
    </div>
  );
}
