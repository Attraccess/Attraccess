import type { ReactNode } from 'react';
import { Badge, cn } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';

interface MobileTabContentProps {
  icon: ReactNode;
  label: string;
  isActive: boolean;
  badgeCount?: number;
}

/** Icon in the "active" pill above the one-line label of a mobile tab bar slot. */
export function MobileTabContent({ icon, label, isActive, badgeCount }: MobileTabContentProps) {
  const { t } = useTranslations({ en, de });

  return (
    <>
      <span
        className={cn(
          'flex h-7 w-13 max-w-full shrink-0 items-center justify-center rounded-[14px] [&_svg]:size-5.5',
          isActive && 'bg-accent-soft',
        )}
      >
        {badgeCount ? (
          <Badge.Anchor>
            {icon}
            {/* Screen readers hear the count after the label, with what it counts. */}
            <Badge
              color="accent"
              variant="primary"
              size="sm"
              className="rounded-full"
              aria-hidden
              data-cy="mobile-tab-badge"
            >
              {badgeCount > 99 ? '99+' : badgeCount}
            </Badge>
          </Badge.Anchor>
        ) : (
          icon
        )}
      </span>
      <span className="w-full truncate text-center text-[10.5px] leading-tight">{label}</span>
      {!!badgeCount && <span className="sr-only">{`, ${t('unreadCount', { count: badgeCount })}`}</span>}
    </>
  );
}
