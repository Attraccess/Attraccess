import { useCallback } from 'react';
import { useActiveSidebarHref } from '../sidebar/useActiveSidebarHref';
import { MoreSheetHelpChip } from './MoreSheetHelpChip';
import { useSidebarEndLinks } from './useSidebarEndLinks';

/** The sidebar's help links as one horizontally scrolling row of chips. */
export function MoreSheetHelpLinks({ onNavigate }: { onNavigate: () => void }) {
  const sections = useSidebarEndLinks();
  const activeHref = useActiveSidebarHref();
  // The sidebar lists them bottom-up (docs last, next to the user); the row starts with the docs.
  const links = [...sections].reverse().flat();
  // The row scrolls sideways; the chip of the current page must not stay hidden beyond its edge. Only the row
  // moves: scrollIntoView would also scroll the sheet body past the tiles.
  const revealChip = useCallback((chip: HTMLLIElement | null) => {
    const row = chip?.parentElement;
    if (!chip || !row) return;
    row.scrollLeft += Math.max(0, chip.getBoundingClientRect().right - row.getBoundingClientRect().right);
  }, []);

  return (
    <ul className="flex gap-1.5 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {links.map((link) => (
        <li key={link.key} className="shrink-0" ref={link.path === activeHref ? revealChip : undefined}>
          <MoreSheetHelpChip link={link} isActive={link.path === activeHref} onNavigate={onNavigate} />
        </li>
      ))}
    </ul>
  );
}
