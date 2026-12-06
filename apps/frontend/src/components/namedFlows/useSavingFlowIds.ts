import { useState } from 'react';

/** The flows whose on/off switch is being saved, so only their rows are locked. */
export function useSavingFlowIds() {
  const [savingFlowIds, setSavingFlowIds] = useState<ReadonlySet<number>>(new Set());
  const markSaving = (flowId: number, saving: boolean) =>
    setSavingFlowIds((current) => {
      const next = new Set(current);
      if (saving) next.add(flowId);
      else next.delete(flowId);
      return next;
    });
  return { savingFlowIds, markSaving };
}
