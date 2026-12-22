// Kept apart from the provider so the canvas, its nodes and the wizard can read it without importing the provider.
import { createContext, useContext } from 'react';
import type { FlowTestStateDto, ResourceFlowEdgeDto, ResourceFlowNodeDto } from '@attraccess/react-query-client';

/**
 * - `loading`: whether someone edits the flow is not known yet; nothing can be changed.
 * - `view`: nobody edits the flow, it runs; the user can start editing.
 * - `edit`: this page holds the edit lease; the flow is paused.
 * - `locked`: someone else edits the flow; it can only be viewed.
 */
export type FlowEditMode = 'loading' | 'view' | 'edit' | 'locked';

export interface FlowTestDraft {
  nodes: ResourceFlowNodeDto[];
  edges: ResourceFlowEdgeDto[];
}

export interface FlowEditSessionContextType {
  mode: FlowEditMode;
  /** True unless this page edits the flow: the canvas, its nodes and the wizard change nothing. */
  readOnly: boolean;
  /** Who else edits the flow, and since when (ISO date); null unless `mode` is `locked`. */
  holder: { displayName: string; since: string } | null;
  isEntering: boolean;
  /**
   * Enters edit mode: the flow is paused while this page renews the lease. True once edit mode started; false when it
   * was refused (someone else edits the flow) or failed, which the page shows.
   */
  enter: () => Promise<boolean>;
  /** Leaves edit mode: the saved flow runs again. */
  leave: () => Promise<void>;
  /**
   * Call before a save request: stops renewing the lease and waits for a renewal on its way, so none can pause the
   * flow again after the save. `onSaved` or `onSaveFailed` ends the hold.
   */
  beforeSave: () => Promise<void>;
  /** A save ended edit mode on the server; the page shows the flow view-only again. */
  onSaved: () => void;
  /** A save failed. When the lease is gone (409), the page shows the flow view-only at once; else editing goes on. */
  onSaveFailed: (error: unknown) => void;
  /**
   * Grows each time the saved canvas turned out to have changed (someone else saved it), when entering edit mode or
   * after someone else stopped editing. An editor that only reads the saved canvas once (the wizard) is keyed on it.
   */
  canvasRevision: number;
  /** The current test of this page (waiting, running or ended); null when there is none. */
  test: FlowTestStateDto | null;
  /** The newest test this page started, kept after it ended: the canvas shows its results. */
  lastTest: FlowTestStateDto | null;
  isStartingTest: boolean;
  /** Tests the unsaved canvas; with `targetNodeId` only up to that node ("Load input data"). */
  startTest: (draft: FlowTestDraft, targetNodeId?: string) => Promise<void>;
  cancelTest: () => Promise<void>;
}

export const FlowEditSessionContext = createContext<FlowEditSessionContextType | undefined>(undefined);

/** The edit session of the flow on this page; undefined outside a `FlowEditSessionProvider` (the flow is editable). */
export function useOptionalFlowEditSession(): FlowEditSessionContextType | undefined {
  return useContext(FlowEditSessionContext);
}
