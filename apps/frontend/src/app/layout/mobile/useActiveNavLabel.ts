import { useActiveSidebarHref } from '../sidebar/useActiveSidebarHref';
import { useSidebarNavigationGroups } from '../sidebar/useSidebarNavigationGroups';
import { useSidebarEndLinks } from './useSidebarEndLinks';

/** The label of the sidebar entry for the current page, or undefined when no entry matches it. */
export function useActiveNavLabel(): string | undefined {
  const activeHref = useActiveSidebarHref();
  const { defaultGroupItems, otherGroups } = useSidebarNavigationGroups();
  const endLinks = useSidebarEndLinks().flat();
  const navItems = [...(defaultGroupItems ?? []), ...otherGroups.flatMap((group) => group.items)];

  return (
    navItems.find((item) => item.href === activeHref)?.label ?? endLinks.find((link) => link.path === activeHref)?.label
  );
}
