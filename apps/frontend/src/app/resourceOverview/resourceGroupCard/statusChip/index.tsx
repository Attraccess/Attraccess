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

  // `key` names what is displayed independent of the language, for the change pulse.
  let shown: { key: string; color: ChipColor; label: string; running?: boolean } | undefined;
  switch (data?.status) {
    case ResourceStatus.MAINTENANCE:
      shown = { key: 'maintenance', color: 'warning', label: t('status.maintenance') };
      break;
    case ResourceStatus.OUT_OF_ORDER:
      shown = { key: 'outOfOrder', color: 'danger', label: t('status.outOfOrder') };
      break;
    case ResourceStatus.IN_USE: {
      const { activeSessionCount: count, maxParallelSessions: max } = data;
      if (max <= 1 || count === null)
        shown = { key: 'inUse', color: 'danger', label: t('status.inUse'), running: true };
      else if (count >= max) shown = { key: 'full', color: 'danger', label: t('status.full'), running: true };
      else
        shown = {
          key: `inUse:${count}/${max}`,
          color: 'warning',
          label: t('status.inUseCount', { count, max }),
          running: true,
        };
      break;
    }
    case ResourceStatus.FREE:
      shown = { key: 'available', color: 'success', label: t('status.available') };
      break;
    default:
    // Hidden activity (null status), pending or failed read: no chip.
  }

  // Keyed on what is displayed, not on its translation: "In use 1/3" -> "2/3" pulses, a language switch does not.
  const pulse = useChangePulse(shown?.key);
  if (!shown) return null;

  return (
    <Chip color={shown.color} className="motion-chip motion-pop" data-pulse={pulseAttribute(pulse)}>
      {/* The dot sits beside the label slot, so the chip keeps HeroUI's padding with and without it. */}
      {shown.running && <LiveDot />}
      <Chip.Label>{shown.label}</Chip.Label>
    </Chip>
  );
}
