import { PropsWithChildren, useState } from 'react';
import { SignedOutControls } from '../../components/SignedOutControls';
import { ServerNotAvailable } from '../serverNotAvailable';
import { OwnPageLayoutContext } from './OwnPageLayoutContext';

const PAGE_CLASS =
  'p-4 md:p-6 lg:p-8 mb-[env(safe-area-inset-bottom)] [:root:has([data-install-banner])_&]:mb-[calc(9rem+env(safe-area-inset-bottom))]';
const FULL_HEIGHT_PAGE_CLASS =
  'flex-1 min-h-0 overflow-hidden pb-[env(safe-area-inset-bottom)] [:root:has([data-install-banner])_&]:pb-[calc(10rem+env(safe-area-inset-bottom))]';

interface SignedOutLayoutProps {
  /** The page fills the area below the controls without padding and scrolls inside itself, as in the signed-in shell. */
  isFullHeight: boolean;
}

/**
 * The frame of the app's pages for visitors who are not signed in: the controls and the page margin of the signed-in
 * shell. Sign-in and first-time setup render UnauthorizedLayout in here; it brings both itself and fills the screen.
 */
export function SignedOutLayout({ children, isFullHeight }: PropsWithChildren<SignedOutLayoutProps>) {
  const [hasOwnLayout, setHasOwnLayout] = useState(false);
  const pageClass = isFullHeight ? FULL_HEIGHT_PAGE_CLASS : PAGE_CLASS;

  return (
    <OwnPageLayoutContext.Provider value={setHasOwnLayout}>
      <div className="bg-background h-[var(--vvh,100dvh)] min-h-0 flex flex-col overflow-y-auto app-scroll-container [:root:has([data-install-banner])_&]:scroll-pb-[calc(10rem+env(safe-area-inset-bottom))]">
        <ServerNotAvailable />
        {!hasOwnLayout && <SignedOutControls className="self-end px-4 pt-[calc(1rem+var(--page-top-inset))]" />}
        {/* One element in both cases, so the page is not mounted again when it reports its own layout (which also brings
            its own main landmark). */}
        <div role={hasOwnLayout ? undefined : 'main'} className={hasOwnLayout ? 'contents' : pageClass}>
          {children}
        </div>
      </div>
    </OwnPageLayoutContext.Provider>
  );
}
