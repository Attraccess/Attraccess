import { useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button, cn } from '@heroui/react';
import { LayoutGridIcon, XIcon } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { activeSidebarHref } from '../sidebar/activeSidebarHref';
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
  const sidebarHref = useActiveSidebarHref();
  const { pathname } = useLocation();
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  // "/" shows the dashboard for anyone with pins, but no sidebar entry points there.
  const tabPathname = pathname === '/' ? '/dashboard' : pathname;
  const activeHref = sidebarHref ?? (pathname === '/' ? '/dashboard' : undefined);

  const slots = MOBILE_TAB_PATHS.map((path) => ({ path, item: defaultGroupItems?.find((item) => item.href === path) }));
  // With no tab at all the navigation has not loaded yet, so "More" must not claim a tab page as its own.
  const isOnTab = slots.some(({ item }) => item)
    ? slots.some(({ item }) => item && item.href === activeHref)
    : !!activeSidebarHref([...MOBILE_TAB_PATHS], tabPathname);
  const isMoreActive = isMoreOpen || !isOnTab;
  // One shared pill slides to the active slot (5-column grid); the open "More" sheet takes it over.
  const activeSlot = isMoreActive ? slots.length : slots.findIndex(({ item }) => item && item.href === activeHref);

  return (
    <nav
      aria-label={t('mainNavigation')}
      className="relative grid h-(--mobile-tab-bar-height) shrink-0 grid-cols-5 border-t border-separator bg-surface pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:hidden"
      data-cy="mobile-tab-bar"
      // Floating UI at the bottom of the screen reads this to sit above the bar (styles.css).
      data-mobile-tab-bar
      // While the sheet is open, React Aria must neither make the bar inert nor treat a tap on it as outside.
      data-react-aria-top-layer={isMoreOpen ? true : undefined}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isMoreOpen) return;
        onMoreOpenChange(false);
        moreButtonRef.current?.focus();
      }}
    >
      {activeSlot >= 0 && (
        <span
          aria-hidden
          className="motion-tab-pill"
          style={{ translate: `${activeSlot * 100}% 0` }}
          data-cy="mobile-tab-pill"
        >
          <span className="h-7 w-13 max-w-full rounded-[14px] bg-accent-soft" />
        </span>
      )}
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
            <MobileTabContent icon={item.icon} label={item.shortLabel} badgeCount={item.badgeCount} />
          </Link>
        );
      })}
      <Button
        ref={moreButtonRef}
        variant="ghost"
        // Drawn like the links beside it: no button fill, and their inset focus outline instead of the outer ring,
        // which the screen edge would cut off.
        className={cn(
          mobileTabClassName(isMoreActive),
          'w-full rounded-none bg-transparent px-0 focus-visible:outline-solid focus-visible:ring-0 focus-visible:ring-offset-0 [--ring-offset-width:0px]',
        )}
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
        />
      </Button>
    </nav>
  );
}
