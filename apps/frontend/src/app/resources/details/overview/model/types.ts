import type {
  ResourceAttentionItem,
  ResourceOverviewZone,
  ResourceSectionState,
  ResourceSlotContext,
} from '@attraccess/plugins-frontend-sdk';
import type { ReactNode } from 'react';

/** Plugin zones, plus `you` (the viewer's own data) and `health` (attention only, no card). */
export type SectionZone = ResourceOverviewZone | 'you' | 'health';

/** What a fix button does: follows an in-app link, runs an action, or opens a section's drawer. */
export interface SectionAction {
  label: string;
  href?: string;
  onPress?: () => void;
  section?: string;
  isPending?: boolean;
}

export type SectionAttentionItem = Omit<ResourceAttentionItem, 'action'> & {
  action?: SectionAction;
  /** Host only: the problem refuses a session start. Counted as "blocking"; plugins cannot set it. */
  blocking?: boolean;
};

export type SectionState = Omit<ResourceSectionState, 'attention'> & { attention?: SectionAttentionItem[] };

/** One section of the resource page. Core features and plugin contributions share this shape. */
export interface OverviewSectionDef {
  key: string;
  zone: SectionZone;
  title: string;
  icon: ReactNode;
  /** A body-only plugin contribution: rendered as is, without card or drawer. */
  isLegacy?: boolean;
  /** Set for plugin contributions: used for error logs and live updates. */
  plugin?: { pluginName: string; manifestName: string; contributionKey?: string };
  /** A hook, called by one probe component per section. */
  useSection?: (context: ResourceSlotContext) => SectionState;
  render: (context: ResourceSlotContext) => ReactNode;
}

export type OverviewSection = OverviewSectionDef & { state: SectionState };

export type AttentionEntry = SectionAttentionItem & { source: string };

/** The drawer that lists every attention item. */
export const ATTENTION_DRAWER_KEY = 'attention';
