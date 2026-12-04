import { Link } from 'react-router-dom';
import { Button, cn } from '@heroui/react';
import { LayoutGridIcon, XIcon } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useActiveSidebarHref } from '../sidebar/useActiveSidebarHref';
import { useSidebarNavigationGroups } from '../sidebar/useSidebarNavigationGroups';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';
import { MobileTabContent } from './MobileTabContent';
import { mobileTabClassName } from './mobileTabClassName';
import { MOBILE_TAB_PATHS } from './mobileTabPaths';

interface MobileTabBarProps {
  isMoreOpen: boolean;
  onMoreOpenChange: (isOpen: boolean) => void;
  /** The id of the "More" sheet, for `aria-controls`. */
  moreSheetId: string;
}

/** The mobile bottom bar: the fixed tab pages the user can see, plus "More" for everything else. */
export function MobileTabBar({ isMoreOpen, onMoreOpenChange, moreSheetId }: MobileTabBarProps) {
  const { t } = useTranslations({ en, de });
  const { defaultGroupItems } = useSidebarNavigationGroups();
  const activeHref = useActiveSidebarHref();

  const slots = MOBILE_TAB_PATHS.map((path) => ({ path, item: defaultGroupItems?.find((item) => item.href === path) }));
  const isOnTab = slots.some(({ item }) => item && item.href === activeHref);
  const isMoreActive = isMoreOpen || !isOnTab;

  return (
    <nav
      aria-label={t('mainNavigation')}
      className="grid h-(--mobile-tab-bar-height) shrink-0 grid-cols-5 border-t border-separator bg-surface pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden"
      data-cy="mobile-tab-bar"
      // Floating UI at the bottom of the screen reads this to sit above the bar (styles.css).
      data-mobile-tab-bar
      // While the sheet is open, React Aria must neither make the bar inert nor treat a tap on it as outside.
      data-react-aria-top-layer={isMoreOpen ? true : undefined}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && isMoreOpen) onMoreOpenChange(false);
      }}
    >
      {slots.map(({ path, item }) => {
        // A page the user cannot see leaves its slot empty, so the others stay where they are.
        if (!item) return <span key={path} aria-hidden />;
        const isActive = item.href === activeHref;
        return (
          <Link
            key={path}
            to={item.href}
            className={mobileTabClassName(isActive)}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onMoreOpenChange(false)}
            data-cy={`mobile-tab-${path.slice(1)}`}
          >
            <MobileTabContent
              icon={item.icon}
              label={item.shortLabel}
              isActive={isActive}
              badgeCount={item.badgeCount}
            />
          </Link>
        );
      })}
      <Button
        variant="ghost"
        className={cn(mobileTabClassName(isMoreActive), 'w-full rounded-none')}
        aria-label={isMoreOpen ? t('closeMenu') : undefined}
        aria-expanded={isMoreOpen}
        aria-controls={isMoreOpen ? moreSheetId : undefined}
        aria-current={isOnTab ? undefined : 'page'}
        onPress={() => onMoreOpenChange(!isMoreOpen)}
        data-cy="mobile-tab-more"
      >
        <MobileTabContent
          icon={isMoreOpen ? <XIcon aria-hidden /> : <LayoutGridIcon aria-hidden />}
          label={t('more')}
          isActive={isMoreActive}
        />
      </Button>
    </nav>
  );
}
