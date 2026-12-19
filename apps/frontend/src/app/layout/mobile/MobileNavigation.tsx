import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { ConfirmableHost } from '@attraccess/plugins-frontend-ui';
import { MobileTabBar } from './MobileTabBar';
import { MoreSheet } from './MoreSheet';
import { useCloseOnOtherDialog } from './useCloseOnOtherDialog';
import { useOnScreenKeyboard } from './useOnScreenKeyboard';

/** The mobile tab bar with its "More" sheet. The bar makes way for the on-screen keyboard. */
export function MobileNavigation() {
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const moreSheetId = useId();
  const isKeyboardOpen = useOnScreenKeyboard();
  const { pathname, key } = useLocation();
  const navigationType = useNavigationType();
  const previousPathname = useRef(pathname);
  const closeMore = useCallback(() => setIsMoreOpen(false), []);
  useCloseOnOtherDialog(moreSheetId, isMoreOpen, closeMore);

  // Any navigation closes the sheet, including back and forward within one path. Only a page replacing its own
  // query does not count.
  useEffect(() => {
    const hasMoved = previousPathname.current !== pathname;
    previousPathname.current = pathname;
    if (hasMoved || navigationType !== 'REPLACE') setIsMoreOpen(false);
  }, [pathname, key, navigationType]);

  return (
    // Hosts the confirmations of the sheet's menus. The sheet closes when such a dialog opens, so they must outlive it.
    <ConfirmableHost>
      {!isKeyboardOpen && (
        <MobileTabBar isMoreOpen={isMoreOpen} onMoreOpenChange={setIsMoreOpen} moreSheetId={moreSheetId} />
      )}
      <MoreSheet id={moreSheetId} isOpen={isMoreOpen} onOpenChange={setIsMoreOpen} />
    </ConfirmableHost>
  );
}
