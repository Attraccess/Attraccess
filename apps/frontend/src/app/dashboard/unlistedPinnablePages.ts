import { FileSpreadsheetIcon } from 'lucide-react';
import type { SidebarItem } from '../layout/sidebar/navigation';

/**
 * Built-in pages without a sidebar entry that can still be pinned, because they were in the sidebar before or are
 * worth a shortcut. Titles: the sidebar translations of `translationKey`. The API's list of pinnable pages includes
 * them; dashboard-items.spec.ts fails when the two drift apart.
 */
export const UNLISTED_PINNABLE_PAGES: SidebarItem[] = [
  // Opened from the header of the Statistics page.
  { path: '/csv-export', translationKey: 'csvExport', icon: FileSpreadsheetIcon },
];
