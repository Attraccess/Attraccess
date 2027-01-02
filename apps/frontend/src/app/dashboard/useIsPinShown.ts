import { useCallback } from 'react';
import { DashboardPinItemType } from '@attraccess/react-query-client';
import { usePinnablePages } from './pinnablePagesContext';
import type { DashboardPin } from './pins';
import { useDashboardWidgets } from './widgets/widgetsContext';

/** Whether a stored pin is on the dashboard. One of a missing core module is not, and returns with the module. */
export function useIsPinShown(): (pin: DashboardPin) => boolean {
  const { isHidden: isPageHidden } = usePinnablePages();
  const { isHidden: isWidgetHidden } = useDashboardWidgets();
  return useCallback(
    ({ itemType, itemId }: DashboardPin) => {
      if (itemType === DashboardPinItemType.PAGE) return !isPageHidden(itemId);
      if (itemType === DashboardPinItemType.WIDGET) return !isWidgetHidden(itemId);
      return true;
    },
    [isPageHidden, isWidgetHidden],
  );
}
