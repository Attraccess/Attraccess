import type { DevicePartDto } from '@attraccess/react-query-client';
import { useDateTimeFormatter, useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { SeenEvent } from '../useDeviceLive';
import { OverviewCard, type CardLevel } from './OverviewCard';
import { useOverviewTranslations } from './useOverviewTranslations';

interface EventsCardProps {
  part: DevicePartDto;
  seen: readonly SeenEvent[];
  level?: CardLevel;
}

/** "Events": what the part can report, and the last ones seen while the page is open. */
export function EventsCard({ part, seen, level = 3 }: Readonly<EventsCardProps>) {
  const { t } = useOverviewTranslations();
  const language = useTranslationState((state) => state.language);
  const formatTime = useDateTimeFormatter({ showSeconds: true });
  const nameOf = (key: string) => part.events.find((event) => event.key === key)?.name[language] ?? key;
  const mine = seen.filter((event) => event.part === part.key);
  const SeenHeading = level === 2 ? 'h3' : 'h4';

  return (
    <OverviewCard title={t('events.title')} level={level} data-cy={`device-events-${part.key}`}>
      {part.events.length === 0 ? (
        <p className="text-sm text-muted">{t('events.none')}</p>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {part.events.map(({ key, name }) => (
              <li key={key} className="wrap-anywhere">
                {name[language]}
              </li>
            ))}
          </ul>
          <div>
            <SeenHeading className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">
              {t('events.seen')}
            </SeenHeading>
            {mine.length === 0 ? (
              <p className="text-muted">{t('events.seenNone')}</p>
            ) : (
              <ul className="divide-y divide-separator">
                {mine.map(({ event, observedAt, missed }) => (
                  <li key={`${event}-${observedAt}`} className="flex flex-wrap justify-between gap-x-4 py-1.5">
                    <span className="wrap-anywhere">
                      {nameOf(event)} {missed && <span className="text-muted">{t('events.missed')}</span>}
                    </span>
                    <span className="text-muted">{String(formatTime(observedAt))}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </OverviewCard>
  );
}
