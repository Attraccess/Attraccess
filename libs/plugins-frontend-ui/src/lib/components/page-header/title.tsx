import {
  createContext,
  PropsWithChildren,
  ReactNode,
  RefObject,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { firstInDocument } from './firstInDocument';

export interface PublishedPageTitle {
  title: ReactNode;
  /** Present when the page's main header has a back action. */
  onBack?: () => void;
}

interface Publication extends PublishedPageTitle {
  header: HTMLElement;
}

interface PageHeaderTitleRegistry {
  register: (header: HTMLElement) => () => void;
  publish: (publication: Publication) => void;
  owner: HTMLElement | null;
}

const PageHeaderTitleRegistryContext = createContext<PageHeaderTitleRegistry | null>(null);
// Separate from the registry, so a published title re-renders only the host's bar and never the page headers.
const PublishedPageTitleContext = createContext<PublishedPageTitle | null>(null);

/**
 * Host only: plugins must not render this provider, or the host's title bar loses their pages.
 *
 * Lets the host show the title and back action of the page's main header (the first PageHeader in document order),
 * including those of plugin pages, in its own bar. Below the md breakpoint that header then hides its heading
 * visually and its back button. Without a provider, PageHeader renders exactly as before.
 */
export function PageHeaderTitleProvider({ children }: PropsWithChildren) {
  const [headers, setHeaders] = useState<HTMLElement[]>([]);
  const [publication, setPublication] = useState<Publication | null>(null);
  const register = useCallback((header: HTMLElement) => {
    setHeaders((current) => [...current, header]);
    return () => {
      setHeaders((current) => current.filter((registered) => registered !== header));
      setPublication((current) => (current?.header === header ? null : current));
    };
  }, []);
  const owner = useMemo(() => firstInDocument(headers), [headers]);
  const registry = useMemo(() => ({ register, publish: setPublication, owner }), [register, owner]);

  return (
    <PageHeaderTitleRegistryContext.Provider value={registry}>
      <PublishedPageTitleContext.Provider value={publication?.header === owner ? publication : null}>
        {children}
      </PublishedPageTitleContext.Provider>
    </PageHeaderTitleRegistryContext.Provider>
  );
}

/** Host only: the title of the page's main header, or null while the page has no PageHeader. */
export function usePublishedPageTitle(): PublishedPageTitle | null {
  return useContext(PublishedPageTitleContext);
}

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
