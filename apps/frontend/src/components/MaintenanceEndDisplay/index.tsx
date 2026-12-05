import { DateTimeDisplay, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { isMaintenanceOverdue, isMaintenancePast, type MaintenanceTiming } from '../../utils/maintenanceState';

import de from './de.json';
import en from './en.json';

interface Props {
  maintenance: MaintenanceTiming;
  now: Date;
  /** Shown when an unfinished maintenance has no expected end. Defaults to nothing. */
  fallback?: string;
}

/**
 * The end of a maintenance: the actual end once it is finished, otherwise its expected end, labelled as such and
 * marked overdue once passed. An expected end never ends a maintenance; only finishing it does.
 */
export function MaintenanceEndDisplay({ maintenance, now, fallback }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });

  if (isMaintenancePast(maintenance)) return <DateTimeDisplay date={maintenance.endTime ?? maintenance.completedAt} />;
  if (!maintenance.endTime) return fallback ? <span>{fallback}</span> : null;

  const overdue = isMaintenanceOverdue(maintenance, now);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <DateTimeDisplay date={maintenance.endTime} />
      <Chip size="sm" variant="soft" color={overdue ? 'warning' : 'default'}>
        {overdue ? t('overdue') : t('expected')}
      </Chip>
    </span>
  );
}
