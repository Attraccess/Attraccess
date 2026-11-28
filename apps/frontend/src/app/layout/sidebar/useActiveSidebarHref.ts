import { useLocation } from 'react-router-dom';
import { activeSidebarHref } from './activeSidebarHref';
import { useSidebarEndNavigation } from './useSidebarEndNavigation';
import { useSidebarNavigationGroups } from './useSidebarNavigationGroups';

/**
 * The href of the one sidebar entry to highlight, chosen across the main navigation and the helpful
 * links together so that two entries are never active at once (ATT-1443). Used by
 * `SidebarNavigation` and `HelpfulLinks`.
 */
export function useActiveSidebarHref(): string | undefined {
  const { pathname } = useLocation();
  const { defaultGroupItems, otherGroups } = useSidebarNavigationGroups();
  const { sidebarEndGroups, sidebarEndSoloItems } = useSidebarEndNavigation();

  return activeSidebarHref(
    [
      ...[...(defaultGroupItems ?? []), ...otherGroups.flatMap((group) => group.items)]
        .filter((item) => !item.isExternal)
        .map((item) => item.href),
      ...[...sidebarEndGroups.flatMap((group) => group.items), ...sidebarEndSoloItems]
        .filter((item) => !item.isExternal)
        .map((item) => item.path),
    ],
    pathname,
  );
}
