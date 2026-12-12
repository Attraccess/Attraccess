import { LiveDot, pulseAttribute, useChangePulse, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ResourceStatus, useGetResourceStatus } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';

import en from './en.json';
import de from './de.json';

interface Props {
  resourceId: number;
}

type ChipColor = 'warning' | 'danger' | 'success';

/**
 * The compact status of a resource. The backend decides it (maintenance > out of order > in use > free, the same
 * rule as the SCADA feed) and hides activity the viewer may not see, so this only maps the answer to a chip.
 * A machine that runs gets the live dot; a status that changes while the chip is shown pulses once.
 */
export function StatusChip(props: Readonly<Props>) {
  const { resourceId } = props;

  const { t } = useTranslations({ de, en });

  // While pending or after an error there is no answer: showing "Available" would be a guess.
  const { data } = useGetResourceStatus({ path: { resourceId } });

  let shown: { color: ChipColor; label: string; running?: boolean } | undefined;
  switch (data?.status) {
    case ResourceStatus.MAINTENANCE:
      shown = { color: 'warning', label: t('status.maintenance') };
      break;
    case ResourceStatus.OUT_OF_ORDER:
      shown = { color: 'danger', label: t('status.outOfOrder') };
      break;
    case ResourceStatus.IN_USE: {
      const { activeSessionCount: count, maxParallelSessions: max } = data;
      if (max <= 1 || count === null) shown = { color: 'danger', label: t('status.inUse'), running: true };
      else if (count >= max) shown = { color: 'danger', label: t('status.full'), running: true };
      else shown = { color: 'warning', label: t('status.inUseCount', { count, max }), running: true };
      break;
    }
    case ResourceStatus.FREE:
      shown = { color: 'success', label: t('status.available') };
      break;
    default:
    // Hidden activity (null status), pending or failed read: no chip.
  }

  const pulse = useChangePulse(shown?.label);
  if (!shown) return null;

  return (
    <Chip color={shown.color} className="motion-chip motion-pop" data-pulse={pulseAttribute(pulse)}>
      {shown.running ? (
        <span className="flex items-center gap-1.5">
          <LiveDot />
          {shown.label}
        </span>
      ) : (
        shown.label
      )}
    </Chip>
  );
}
