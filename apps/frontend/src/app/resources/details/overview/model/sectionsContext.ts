import { createContext } from 'react';
import type { AttentionEntry, OverviewSection } from './types';

export interface OverviewSectionsValue {
  resourceId: number;
  /** Visible, non-empty sections in page order. */
  sections: OverviewSection[];
  attention: AttentionEntry[];
  /** Whether the viewer gets the "Running this machine" region. */
  hasManagerRegion: boolean;
  /** Below the app shell's mobile breakpoint. */
  isPhone: boolean;
  openKey: string | null;
  openSection: (key: string) => void;
  closeSection: () => void;
  /** Hides a section whose body failed to render. */
  dropSection: (key: string) => void;
}

export const OverviewSectionsContext = createContext<OverviewSectionsValue | null>(null);
