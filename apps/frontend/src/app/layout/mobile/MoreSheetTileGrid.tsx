import type { NavigationItem } from '../sidebar/useSidebarNavigationGroups';
import { MoreSheetTile } from './MoreSheetTile';

interface MoreSheetTileGridProps {
  items: NavigationItem[];
  activeHref: string | undefined;
  onNavigate: () => void;
}

export function MoreSheetTileGrid({ items, activeHref, onNavigate }: MoreSheetTileGridProps) {
  return (
    <ul className="grid grid-cols-5">
      {items.map((item) => (
        <li key={item.href} className="min-w-0">
          <MoreSheetTile item={item} isActive={item.href === activeHref} onNavigate={onNavigate} />
        </li>
      ))}
    </ul>
  );
}
