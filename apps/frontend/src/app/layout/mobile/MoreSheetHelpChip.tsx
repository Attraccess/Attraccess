import { Link } from 'react-router-dom';
import { Chip, cn } from '@heroui/react';
import { ExternalLinkIcon } from 'lucide-react';
import type { SidebarEndLink } from './useSidebarEndLinks';

interface MoreSheetHelpChipProps {
  link: SidebarEndLink;
  isActive: boolean;
  onNavigate: () => void;
}

export function MoreSheetHelpChip({ link, isActive, onNavigate }: MoreSheetHelpChipProps) {
  const Icon = link.icon;
  // The link is 44 px high for the finger; the chip inside stays small.
  const className =
    'flex h-11 items-center rounded-full no-underline focus-visible:outline-2 focus-visible:outline-focus';
  const dataCy = `mobile-more-chip-${link.key}`;
  const content = (
    <Chip
      variant="tertiary"
      className={cn(
        'gap-1.5 whitespace-nowrap rounded-full border border-border px-2.5 py-1 text-xs text-muted',
        isActive && 'font-semibold text-foreground',
      )}
    >
      <span
        className={cn(
          'flex items-center justify-center',
          isActive && '-my-0.5 -ml-1 size-5 rounded-[6px] bg-accent text-accent-foreground',
        )}
      >
        <Icon size={14} aria-hidden />
      </span>
      {link.label}
      {link.isExternal && <ExternalLinkIcon size={12} aria-hidden />}
    </Chip>
  );

  if (link.isExternal) {
    return (
      <a
        href={link.path}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        onClick={onNavigate}
        data-cy={dataCy}
      >
        {content}
      </a>
    );
  }

  return (
    <Link
      to={link.path}
      className={className}
      aria-current={isActive ? 'page' : undefined}
      onClick={onNavigate}
      data-cy={dataCy}
    >
      {content}
    </Link>
  );
}
