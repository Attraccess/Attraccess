// The print started from the editor, for as long as it is under way. Used by ProjectEditor.
import { useState } from 'react';
import type { MachineView } from '../api';
import { isRunning } from '../shared/format';

/** `view`: the printer as it is known now; `fileId`: the kept result that is shown. */
export function useStartedPrint(view: MachineView | null | undefined, fileId: number | null) {
  /** The kept result that was started from here, and what was known of the printer then. */
  const [started, setStarted] = useState<{ fileId: number; view: unknown } | null>(null);
  const isSending = view?.starting === 'sending';
  const isUnderWay = isSending || isRunning(view?.state ?? null);
  // It ended, or never began: what the printer does next is not this print.
  if (started && !isUnderWay && view !== started.view) setStarted(null);
  const state: 'sending' | 'printing' = isSending ? 'sending' : 'printing';
  /** What became of it, where its own result is the one that is shown. */
  const startedHere = started && started.fileId === fileId ? state : null;
  return { started, startedHere, setStarted };
}
