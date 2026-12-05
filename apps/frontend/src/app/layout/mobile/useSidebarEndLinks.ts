import type { LucideProps } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { SidebarItem } from '../sidebar/navigation';
import { useSidebarEndNavigation } from '../sidebar/useSidebarEndNavigation';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';

export interface SidebarEndLink {
  key: string;
  path: string;
  label: string;
  icon: React.FunctionComponent<LucideProps>;
  isExternal?: boolean;
}

/**
 * The sidebar's help links with their labels, one list per top-level entry in tree order. Used by the "More" sheet's
 * chips and the title bar's fallback label.
 */
export function useSidebarEndLinks(): SidebarEndLink[][] {
  const { t } = useTranslations({ en, de });
  const { sidebarEndEntries } = useSidebarEndNavigation();

  const link = (item: SidebarItem, labelKey: string): SidebarEndLink => ({
    key: item.translationKey as string,
    path: item.path,
    label: t(labelKey),
    icon: item.icon,
    isExternal: item.isExternal,
  });

  return sidebarEndEntries.map((entry) =>
    'items' in entry
      ? entry.items.map((item) => link(item, `endItems.groups.${entry.translationKey}.items.${item.translationKey}`))
      : [link(entry, `endItems.${entry.translationKey}`)],
  );
}
