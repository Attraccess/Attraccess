import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import type { DeviceLastRestoreDto } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';
import { ACTION_OUTCOME_STATUS } from '../../shared/actionOutcomeStatus';
import { deviceValueName } from '../../shared/deviceValueName';
import { useOverviewTranslations } from '../overview/useOverviewTranslations';
import { useDetailsTranslations } from '../useDetailsTranslations';

interface LastRestoreProps {
  restore: DeviceLastRestoreDto;
}

/** When Attraccess put something back the last time, and what became of it. */
export function LastRestore({ restore }: Readonly<LastRestoreProps>) {
  const { t, language } = useDetailsTranslations();
  const { t: tOverview } = useOverviewTranslations();
  const formatTime = useDateTimeFormatter({ showSeconds: true });
  return (
    <div className="text-sm" data-cy="device-interruption-last">
      <h3 className="mb-1 font-medium">{t('interruption.lastRestore', { time: String(formatTime(restore.at)) })}</h3>
      <ul className="divide-y divide-separator">
        {restore.results.map((result) => (
          <li
            key={`${result.part}/${result.action}`}
            className="flex flex-wrap items-center justify-between gap-x-4 py-1.5"
          >
            <span className="wrap-anywhere">{deviceValueName(result, language)}</span>
            <Chip size="sm" variant="soft" color={ACTION_OUTCOME_STATUS[result.outcome]}>
              {tOverview(`actions.outcomeLabel.${result.outcome}`)}
            </Chip>
          </li>
        ))}
      </ul>
    </div>
  );
}
