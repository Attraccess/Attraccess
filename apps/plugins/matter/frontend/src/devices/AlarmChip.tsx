import { Chip } from '@heroui/react';
import { SirenIcon } from 'lucide-react';
import { useMatterTranslations } from '../i18n';
import type { AlarmOverviewRow } from './api';

/** The active alarms of one device as a red chip naming what alarms (smoke, a leak, a jammed lock). */
export function AlarmChip({ alarms }: Readonly<{ alarms: readonly AlarmOverviewRow[] }>) {
  const { t } = useMatterTranslations();
  const what = [...new Set(alarms.map((alarm) => t(alarm.labelKey)))].join(', ');
  return (
    <Chip size="sm" variant="primary" color="danger" data-cy="matter-alarm-chip">
      <SirenIcon className="mt:h-3.5 mt:w-3.5" aria-hidden />
      <span>{t('devices.alarm', { what })}</span>
    </Chip>
  );
}
