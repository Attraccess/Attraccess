import { useId } from 'react';
import { useActiveSidebarHref } from '../sidebar/useActiveSidebarHref';
import { useSidebarNavigationGroups } from '../sidebar/useSidebarNavigationGroups';
import { MoreSheetTileGrid } from './MoreSheetTileGrid';
import { MOBILE_TAB_PATHS } from './mobileTabPaths';

/** The pages without a tab: the remaining ungrouped entries, then one section per sidebar group. */
export function MoreSheetNavigation({ onNavigate }: { onNavigate: () => void }) {
  const { defaultGroupItems, otherGroups } = useSidebarNavigationGroups();
  const activeHref = useActiveSidebarHref();
  const headingId = useId();
  const mainItems = (defaultGroupItems ?? []).filter((item) => !MOBILE_TAB_PATHS.includes(item.href));

  return (
    <>
      {mainItems.length > 0 && <MoreSheetTileGrid items={mainItems} activeHref={activeHref} onNavigate={onNavigate} />}
      {otherGroups.map((group, index) => (
        // By index: a plugin's group id may contain characters that do not work in an id reference.
        <section key={group.id} aria-labelledby={`${headingId}-${index}`}>
          <h2
            id={`${headingId}-${index}`}
            className="px-1.5 pb-0.5 pt-2 text-[11px] font-bold uppercase tracking-wider text-muted"
          >
            {group.label}
          </h2>
          <MoreSheetTileGrid items={group.items} activeHref={activeHref} onNavigate={onNavigate} />
        </section>
      ))}
    </>
  );
}
