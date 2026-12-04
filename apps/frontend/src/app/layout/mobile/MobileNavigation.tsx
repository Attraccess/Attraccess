import { useEffect, useId, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { MobileTabBar } from './MobileTabBar';
import { MoreSheet } from './MoreSheet';
import { useOnScreenKeyboard } from './useOnScreenKeyboard';

/** The mobile tab bar with its "More" sheet. The bar makes way for the on-screen keyboard. */
export function MobileNavigation() {
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const moreSheetId = useId();
  const isKeyboardOpen = useOnScreenKeyboard();
  const { pathname } = useLocation();

  useEffect(() => setIsMoreOpen(false), [pathname]);

  return (
    <>
      {!isKeyboardOpen && (
        <MobileTabBar isMoreOpen={isMoreOpen} onMoreOpenChange={setIsMoreOpen} moreSheetId={moreSheetId} />
      )}
      <MoreSheet id={moreSheetId} isOpen={isMoreOpen} onOpenChange={setIsMoreOpen} />
    </>
  );
}
