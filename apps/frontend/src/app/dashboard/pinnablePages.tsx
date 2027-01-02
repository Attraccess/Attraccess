import { PropsWithChildren, useMemo } from 'react';
import { PuzzleIcon } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  buildSidebarEndItems,
  SIDEBAR_ITEMS,
  SidebarItem,
  SidebarItemGroup,
  useSidebarItems,
} from '../layout/sidebar/navigation';
import { usePluginSidebarContributions } from '../layout/sidebar/usePluginSidebarContributions';
import { useShowNavItem } from '../layout/sidebar/useShowNavItem';
import usePluginState from '../plugins/plugin.state';
import { useLicensedModules } from '../../components/licenseRefusal/useLicensedModules';
import sidebarDe from '../layout/sidebar.de.json';
import sidebarEn from '../layout/sidebar.en.json';
import { PinnablePage, PinnablePages, PinnablePagesContext } from './pinnablePagesContext';
import { UNLISTED_PINNABLE_PAGES } from './unlistedPinnablePages';
import { useIsPageOfMissingModule } from './widgets/access';
import { GALLERY_GROUP_BY_SIDEBAR_KEY, pluginGalleryGroupId } from './widgets/groups';

const DASHBOARD_PATH = '/dashboard';

type Translate = (key: string) => string;

// Mirrors the translation keys the sidebar uses for the same entries.
function builtInPages(items: (SidebarItem | SidebarItemGroup)[], prefix: string, t: Translate) {
  return items.flatMap((item) =>
    (item.isGroup ? item.items : [item as SidebarItem])
      .filter((entry) => !entry.isExternal && entry.path !== DASHBOARD_PATH)
      .map((entry): PinnablePage => ({
        path: entry.path,
        title: item.isGroup
          ? t(`${prefix}groups.${item.translationKey}.items.${entry.translationKey}`)
          : t(prefix ? `${prefix}${entry.translationKey}` : `groups.##default##.items.${entry.translationKey}`),
        icon: <entry.icon size={20} aria-hidden />,
        badgeCount: entry.badgeCount,
        galleryGroup:
          GALLERY_GROUP_BY_SIDEBAR_KEY[entry.translationKey ?? ''] ??
          (item.isGroup ? GALLERY_GROUP_BY_SIDEBAR_KEY[item.translationKey] : undefined) ??
          'other',
      })),
  );
}

/**
 * The pages a user can pin, built from the same registry and access checks as the sidebar: built-in sidebar entries
 * (license and route permissions applied), the unlisted built-in pages and plugin sidebar entries whose plugin lists
 * them in `dashboardPaths`.
 */
function useComputedPinnablePages(): PinnablePages {
  const { t } = useTranslations({ en: sidebarEn, de: sidebarDe });
  const { isSettled: isLicenseSettled } = useLicensedModules();
  const isHidden = useIsPageOfMissingModule();
  const licensedItems = useSidebarItems();
  const showNavItem = useShowNavItem();
  const { pluginNavItems } = usePluginSidebarContributions();
  const plugins = usePluginState((state) => state.plugins);
  const arePluginsInitialized = usePluginState((state) => state.isInitialized);

  return useMemo(() => {
    const endItems = buildSidebarEndItems('', '');
    // The first plugin that lists a path owns it, as for widget ids.
    const pluginOfPath = new Map<string, string>();
    plugins.forEach((manifest) =>
      (manifest.main.frontend?.dashboardPaths ?? []).forEach(
        (path) => pluginOfPath.has(path) || pluginOfPath.set(path, manifest.name),
      ),
    );
    const pluginPages = pluginNavItems.flatMap((item): PinnablePage[] => {
      const pluginName = pluginOfPath.get(item.path);
      if (!pluginName) return [];
      return [
        {
          path: item.path,
          title: item.label,
          icon: item.icon ?? <PuzzleIcon size={20} aria-hidden />,
          galleryGroup: pluginGalleryGroupId(pluginName),
        },
      ];
    });

    const unlisted = builtInPages(UNLISTED_PINNABLE_PAGES, '', t);
    const known = [
      ...builtInPages(SIDEBAR_ITEMS, '', t),
      ...unlisted,
      ...builtInPages(endItems, 'endItems.', t),
      ...pluginPages,
    ];
    const pages = [
      ...builtInPages(licensedItems, '', t),
      ...unlisted,
      ...builtInPages(endItems, 'endItems.', t),
      ...pluginPages,
    ].filter(showNavItem);

    return {
      pages,
      titleOf: (path: string) => known.find((page) => page.path === path)?.title,
      isHidden,
      isReady: isLicenseSettled && arePluginsInitialized,
    };
  }, [t, isLicenseSettled, isHidden, licensedItems, showNavItem, pluginNavItems, plugins, arePluginsInitialized]);
}

export function PinnablePagesProvider({ children }: PropsWithChildren) {
  const pinnablePages = useComputedPinnablePages();
  return <PinnablePagesContext.Provider value={pinnablePages}>{children}</PinnablePagesContext.Provider>;
}
