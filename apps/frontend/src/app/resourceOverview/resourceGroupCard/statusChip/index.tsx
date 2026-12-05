import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { ResourceStatus, useGetResourceStatus } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';

import en from './en.json';
import de from './de.json';

interface Props {
  resourceId: number;
}

/**
 * The compact status of a resource. The backend decides it (maintenance > out of order > in use > free, the same
 * rule as the SCADA feed) and hides activity the viewer may not see, so this only maps the answer to a chip.
 */
export function StatusChip(props: Readonly<Props>) {
  const { resourceId } = props;

  const { t } = useTranslations({ de, en });

  // While pending or after an error there is no answer: showing "Available" would be a guess.
  const { data } = useGetResourceStatus({ path: { resourceId } });

  switch (data?.status) {
    case ResourceStatus.MAINTENANCE:
      return <Chip color="warning">{t('status.maintenance')}</Chip>;
    case ResourceStatus.OUT_OF_ORDER:
      return <Chip color="danger">{t('status.outOfOrder')}</Chip>;
    case ResourceStatus.IN_USE: {
      const { activeSessionCount: count, maxParallelSessions: max } = data;
      if (max <= 1 || count === null) {
        return <Chip color="danger">{t('status.inUse')}</Chip>;
      }
      if (count >= max) {
        return <Chip color="danger">{t('status.full')}</Chip>;
      }
      return <Chip color="warning">{t('status.inUseCount', { count, max })}</Chip>;
    }
    case ResourceStatus.FREE:
      return <Chip color="success">{t('status.available')}</Chip>;
    default:
      // Hidden activity (null status), pending or failed read.
      return null;
  }
}
