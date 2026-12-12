import type { ResourceSectionState } from '@attraccess/plugins-frontend-sdk';
import { useSyncExternalStore } from 'react';
import { useShellyTranslations } from '../i18n';
import { describeResourceSection, withUnknownReachability } from './describeResourceSection';
import type { ResourceAccess } from './resourceAccess';
import { isAccessDenied, usesShelly, useResourceDevicesQuery } from './useResourceDevicesQuery';

/** What the resource page's Shelly tile reports while its drawer is closed. */
export function useResourceDevicesSection(resourceId: number, access: ResourceAccess): ResourceSectionState {
  const allowed = useSyncExternalStore(access.subscribe, access.getSnapshot);
  const query = useResourceDevicesQuery(resourceId, allowed);
  const { t } = useShellyTranslations();

  if (!allowed || isAccessDenied(query.error)) return { isEmpty: true };
  // A failed lookup is not worth cluttering the resource page; the Shelly page shows details.
  if (!query.data) return query.errorUpdatedAt === 0 ? { isLoading: true } : { isEmpty: true };
  if (!usesShelly(query.data)) return { isEmpty: true };
  const data = query.isError ? withUnknownReachability(query.data) : query.data;
  return describeResourceSection(data, { t });
}
