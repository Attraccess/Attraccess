import { useContext } from 'react';
import { PublishedPageTitle, PublishedPageTitleContext } from './pageHeaderTitleContext';

/** Host only: the title of the page's main header, or null while the page has no PageHeader. */
export function usePublishedPageTitle(): PublishedPageTitle | null {
  return useContext(PublishedPageTitleContext);
}
