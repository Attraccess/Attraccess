import { LiveDot, pulseAttribute, useChangePulse, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { useResourceStatus, ResourceStatus } from '../model/useResourceStatus';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

const COLOR: Record<ResourceStatus['kind'], 'success' | 'accent' | 'warning' | 'danger'> = {
  available: 'success',
  mine: 'accent',
  inUse: 'warning',
  maintenance: 'warning',
  blocked: 'danger',
};

export function StatusChip({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const status = useResourceStatus(resourceId);
  // One emphasis when the status changes while the page is open; the colour crossfades at every motion level.
  const pulse = pulseAttribute(useChangePulse(status?.kind));
  if (!status) return null;
  const running = status.kind === 'mine' || status.kind === 'inUse';
  return (
    <Chip
      color={COLOR[status.kind]}
      variant="soft"
      size="sm"
      className="motion-chip motion-pop shrink-0"
      data-pulse={pulse}
      data-cy="resource-status-chip"
    >
      {running ? (
        <span className="flex items-center gap-1.5">
          <LiveDot />
          {t(`status.${status.kind}`)}
        </span>
      ) : (
        t(`status.${status.kind}`)
      )}
    </Chip>
  );
}
