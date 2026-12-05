import { PropsWithChildren, useCallback, useMemo, useState } from 'react';
import { firstInDocument } from './firstInDocument';
import { PageHeaderTitleRegistryContext, Publication, PublishedPageTitleContext } from './pageHeaderTitleContext';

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
