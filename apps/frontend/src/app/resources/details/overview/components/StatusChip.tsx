import { useTranslations } from '@attraccess/plugins-frontend-ui';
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
  if (!status) return null;
  return (
    <Chip color={COLOR[status.kind]} variant="soft" size="sm" className="shrink-0" data-cy="resource-status-chip">
      {t(`status.${status.kind}`)}
    </Chip>
  );
}
