import type { ResourceSectionState } from '@attraccess/plugins-frontend-sdk';
import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import { useMatterPermissions } from '../permissions';
import { describeResourceSection, withUnknownHealth } from './describeResourceSection';
import { isAccessDenied, usesMatter, useResourceDevicesQuery } from './useResourceDevicesQuery';

/**
 * What the resource page's Matter tile reports while its drawer is closed. The host shows it to resource managers;
 * it needs `resources.update` and `matter.devices.read` together, like the API (and the device pages its links open).
 */
export function useResourceDevicesSection(resourceId: number): ResourceSectionState {
  const { canReadResourceDevices: canRead } = useMatterPermissions();
  const query = useResourceDevicesQuery(resourceId, canRead);
  const { t } = useMatterTranslations();
  const formatDateTime = useDateTimeFormatter();

  if (!canRead || isAccessDenied(query.error)) return { isEmpty: true };
  // A failed lookup is not worth cluttering the resource page; the Matter page shows details.
  if (!query.data) return query.errorUpdatedAt === 0 ? { isLoading: true } : { isEmpty: true };
  if (!usesMatter(query.data)) return { isEmpty: true };
  const data = query.isError ? withUnknownHealth(query.data) : query.data;
  return describeResourceSection(data, { t, formatDateTime: (value) => String(formatDateTime(value)) });
}
