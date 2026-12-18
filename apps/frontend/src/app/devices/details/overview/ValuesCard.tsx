import type { DevicePartDto } from '@attraccess/react-query-client';
import { Button, LiveDot, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { RefreshCwIcon } from 'lucide-react';
import { DeviceReadingText } from '../../shared/DeviceReadingText';
import { OverviewCard, type CardLevel } from './OverviewCard';
import { useFreshnessText } from './useFreshnessText';
import { useNow } from './useNow';
import { useOverviewTranslations } from './useOverviewTranslations';
import { useReadNow } from './useReadNow';

interface ValuesCardProps {
  provider: string;
  deviceId: string;
  part: DevicePartDto;
  isLive: boolean;
  level?: CardLevel;
}

/** "Current values": each state with its value, unit and how old it is; live while the page listens. */
export function ValuesCard({ provider, deviceId, part, isLive, level }: Readonly<ValuesCardProps>) {
  const { t } = useOverviewTranslations();
  const language = useTranslationState((state) => state.language);
  const freshness = useFreshnessText(useNow());
  const { canRead, readNow, isReading } = useReadNow(provider, deviceId, part);

  return (
    <OverviewCard
      title={t('values.title')}
      level={level}
      data-cy={`device-values-${part.key}`}
      accessory={
        <div className="flex items-center gap-3">
          {isLive && (
            <span className="flex items-center gap-1.5 text-xs text-success" data-cy="device-live">
              <LiveDot />
              {t('values.live')}
            </span>
          )}
          {canRead && (
            <Button
              size="sm"
              variant="secondary"
              isPending={isReading}
              onPress={() => void readNow()}
              data-cy="device-read-now"
            >
              <RefreshCwIcon className="size-3.5" />
              {t('values.readNow')}
            </Button>
          )}
        </div>
      }
    >
      {part.states.length === 0 ? (
        <p className="text-sm text-muted">{t('values.none')}</p>
      ) : (
        <ul className="divide-y divide-separator text-sm">
          {part.states.map((state) => (
            <li
              key={state.key}
              className="flex flex-wrap items-baseline justify-between gap-x-4 py-2"
              data-cy="device-state"
            >
              <span className="wrap-anywhere">{state.name[language]}</span>
              <span className="flex flex-col items-end text-end">
                <DeviceReadingText kind={state} reading={state.reading} isDetailed />
                {state.reading.available && freshness(state.reading.observedAt) && (
                  <span className="text-xs text-muted">{freshness(state.reading.observedAt)}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </OverviewCard>
  );
}
