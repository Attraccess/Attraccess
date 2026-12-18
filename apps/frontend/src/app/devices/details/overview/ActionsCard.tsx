import type { DevicePartDto } from '@attraccess/react-query-client';
import { ActionRow } from './ActionRow';
import { OverviewCard, type CardLevel } from './OverviewCard';
import { useOverviewTranslations } from './useOverviewTranslations';
import { useRunDeviceAction } from './useRunDeviceAction';

interface ActionsCardProps {
  provider: string;
  deviceId: string;
  deviceName: string;
  part: DevicePartDto;
  level?: CardLevel;
}

/** "Test actions": each action of a part with a Run button and the outcome of the last run. */
export function ActionsCard({ provider, deviceId, deviceName, part, level }: Readonly<ActionsCardProps>) {
  const { t } = useOverviewTranslations();
  const { run, running, results } = useRunDeviceAction({ provider, deviceId, part: part.key });

  return (
    <OverviewCard
      title={t('actions.title')}
      description={t('actions.hint')}
      level={level}
      data-cy={`device-actions-${part.key}`}
    >
      {part.actions.length === 0 ? (
        <p className="text-sm text-muted">{t('actions.none')}</p>
      ) : (
        <ul className="divide-y divide-separator">
          {part.actions.map((action) => (
            <ActionRow
              key={action.key}
              action={action}
              deviceName={deviceName}
              isRunning={running === action.key}
              isBusy={running !== null}
              result={results[action.key]}
              onRun={(args, confirmed) => run(action.key, args, confirmed)}
            />
          ))}
        </ul>
      )}
    </OverviewCard>
  );
}
