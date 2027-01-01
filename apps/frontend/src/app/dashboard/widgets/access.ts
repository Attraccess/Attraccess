import { useCallback } from 'react';
import { SIDEBAR_ITEMS, SidebarItem } from '../../layout/sidebar/navigation';
import { useShowNavItem } from '../../layout/sidebar/useShowNavItem';
import { useLicensedModules } from '../../../components/licenseRefusal/useLicensedModules';

// The license module the sidebar requires for a path, from the entry itself or its group.
const LICENSE_MODULE_BY_PATH = new Map(
  SIDEBAR_ITEMS.flatMap((item) =>
    item.isGroup
      ? item.items.map((entry): [string, string | undefined] => [entry.path, entry.licenseModule ?? item.licenseModule])
      : [[(item as SidebarItem).path, item.licenseModule] as [string, string | undefined]],
  ),
);

/** Whether a page belongs to a core module that is missing, as opposed to a permission the user lacks. */
export function useIsPageOfMissingModule() {
  const { isModuleMissing } = useLicensedModules();
  return useCallback(
    (path: string) => {
      const licenseModule = LICENSE_MODULE_BY_PATH.get(path);
      return !!licenseModule && isModuleMissing(licenseModule);
    },
    [isModuleMissing],
  );
}

/**
 * Whether the user may open a page, by the same rules as the sidebar: the route's auth requirement and, for sidebar
 * pages, their license module. Widgets gate themselves and each of their links with it.
 */
export function useCanOpenPage() {
  const showNavItem = useShowNavItem();
  // Also used on the logged-out pages of the layout; the license is not requested while signed out.
  const { isModuleLicensed } = useLicensedModules();

  return useCallback(
    (path: string) => {
      const licenseModule = LICENSE_MODULE_BY_PATH.get(path);
      if (licenseModule && !isModuleLicensed(licenseModule)) return false;
      return showNavItem({ path });
    },
    [showNavItem, isModuleLicensed],
  );
}
