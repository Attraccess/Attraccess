import { DrawerBody, DrawerHandle } from '@heroui/react';
import { StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import de from '../sidebar.de.json';
import en from '../sidebar.en.json';
import { MoreSheetAccount } from './MoreSheetAccount';
import { MoreSheetHelpLinks } from './MoreSheetHelpLinks';
import { MoreSheetNavigation } from './MoreSheetNavigation';

interface MoreSheetProps {
  id: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

// Backdrop and sheet end above the tab bar, which stays visible, undimmed and tappable.
const ABOVE_TAB_BAR = 'bottom-auto h-[calc(var(--visual-viewport-height)-var(--mobile-tab-bar-height))]';

/** The bottom sheet behind "More": every page without a tab, the help links and the account controls. */
export function MoreSheet({ id, isOpen, onOpenChange }: MoreSheetProps) {
  const { t } = useTranslations({ en, de });
  const close = () => onOpenChange(false);

  return (
    <StandardDrawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      // The sheet slides in from below and must not paint over the tab bar on the way, or take its taps. HeroUI
      // animates the content element itself, so the clip has to sit on the backdrop around it.
      backdropProps={{ className: `${ABOVE_TAB_BAR} [clip-path:inset(0)]` }}
      contentProps={{ placement: 'bottom', className: ABOVE_TAB_BAR }}
      dialogProps={{
        id,
        'aria-label': t('more'),
        // Leaves room for the top bar above the sheet.
        className:
          'max-h-[calc(100%-3.75rem)] rounded-t-[12px] p-0 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]',
        // Spread: object literals do not accept data attributes as plain keys.
        ...{ 'data-cy': 'mobile-more-sheet' },
      }}
    >
      <DrawerHandle className="pt-2" />
      <DrawerBody className="m-0 px-1.5 py-0">
        <MoreSheetNavigation onNavigate={close} />
        <MoreSheetHelpLinks onNavigate={close} />
      </DrawerBody>
      <MoreSheetAccount onNavigate={close} />
    </StandardDrawer>
  );
}
