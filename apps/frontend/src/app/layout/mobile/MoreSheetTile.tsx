import { Link } from 'react-router-dom';
import { cn } from '@heroui/react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { NavigationItem } from '../sidebar/useSidebarNavigationGroups';

interface MoreSheetTileProps {
  item: NavigationItem;
  isActive: boolean;
  onNavigate: () => void;
}

/** One page in the "More" sheet: its icon in a soft square above a short label. */
export function MoreSheetTile({ item, isActive, onNavigate }: MoreSheetTileProps) {
  // For the hyphenation of a long label.
  const language = useTranslationState((state) => state.language);
  const className = cn(
    'flex h-full min-h-14.5 flex-col items-center gap-1 rounded-lg pb-1.5 pt-2 text-center text-[10.5px] leading-tight text-foreground no-underline hover:bg-surface-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
    isActive && 'font-semibold',
  );
  const dataCy = `mobile-more-tile-${item.href.replace(/^\//, '')}`;
  // A short label is for the eye; screen readers get the full name, which contains it.
  const ariaLabel = item.shortLabel !== item.label ? item.label : undefined;
  const content = (
    <>
      <span
        className={cn(
          'flex h-7.5 w-9.5 shrink-0 items-center justify-center rounded-[8px] bg-surface-secondary [&_svg]:size-5',
          // Logos with a fixed brand colour would be unreadable on the accent fill, so they take its foreground.
          isActive &&
            'bg-accent text-accent-foreground [&_svg_[fill]:not([fill=none])]:fill-current [&_svg[fill]:not([fill=none])]:fill-current',
        )}
      >
        {item.icon}
      </span>
      <span lang={language} className="line-clamp-2 w-full hyphens-auto break-words tracking-tight">
        {item.shortLabel}
      </span>
    </>
  );

  if (item.isExternal) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        aria-label={ariaLabel}
        onClick={onNavigate}
        data-cy={dataCy}
      >
        {content}
      </a>
    );
  }

  return (
    <Link
      to={item.href}
      className={className}
      aria-label={ariaLabel}
      aria-current={isActive ? 'page' : undefined}
      onClick={onNavigate}
      data-cy={dataCy}
    >
      {content}
    </Link>
  );
}
