import { createContext, ReactNode } from 'react';

export interface PublishedPageTitle {
  title: ReactNode;
  /** Present when the page's main header has a back action. */
  onBack?: () => void;
}

export interface Publication extends PublishedPageTitle {
  header: HTMLElement;
}

interface PageHeaderTitleRegistry {
  register: (header: HTMLElement) => () => void;
  publish: (publication: Publication) => void;
  owner: HTMLElement | null;
}

export const PageHeaderTitleRegistryContext = createContext<PageHeaderTitleRegistry | null>(null);
// Separate from the registry, so a published title re-renders only the host's bar and never the page headers.
export const PublishedPageTitleContext = createContext<PublishedPageTitle | null>(null);
