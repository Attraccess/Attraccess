import { ReactNode, RefObject, useCallback, useContext, useLayoutEffect, useRef } from 'react';
import { PageHeaderTitleRegistryContext } from './pageHeaderTitleContext';

/** Publishes this header's title to the host when it is the page's main header, and tells whether it is. */
export function usePageHeaderTitle(
  header: RefObject<HTMLElement | null>,
  title: ReactNode,
  onBack: (() => void) | undefined,
): boolean {
  const registry = useContext(PageHeaderTitleRegistryContext);
  const register = registry?.register;
  const publish = registry?.publish;
  const isOwner = !!registry && registry.owner !== null && registry.owner === header.current;

  // The back action changes identity on every render; publish a stable one that calls the latest.
  const latestOnBack = useRef(onBack);
  useLayoutEffect(() => {
    latestOnBack.current = onBack;
  });
  const goBack = useCallback(() => latestOnBack.current?.(), []);
  const hasBack = !!onBack;

  useLayoutEffect(() => {
    // A header inside a drawer or modal titles that overlay, not the page behind it.
    if (!register || !header.current || header.current.closest('[role="dialog"], [role="alertdialog"]')) {
      return undefined;
    }
    return register(header.current);
  }, [register, header]);

  useLayoutEffect(() => {
    if (isOwner && publish && header.current) {
      publish({ header: header.current, title, onBack: hasBack ? goBack : undefined });
    }
  }, [isOwner, publish, header, title, hasBack, goBack]);

  return isOwner;
}
