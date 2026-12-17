import type { MutableRefObject } from 'react';

/**
 * What the page that switches the editor mode asks of the editor below it (the wizard or the canvas): whether it holds
 * changes that are not saved, and a way to save them. Rejects when saving fails.
 */
export interface EditorState {
  isDirty: boolean;
  /** False while the editor holds changes that cannot be saved as they are (the wizard with an unfinished device). */
  canSave?: boolean;
  save: () => Promise<void>;
}

export type EditorBridge = MutableRefObject<EditorState | null>;
