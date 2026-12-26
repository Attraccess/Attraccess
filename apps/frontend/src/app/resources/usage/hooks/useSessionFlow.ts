import { useCallback, useRef, useState } from 'react';

/**
 * One flow at a time for the controls of one card: `run` ignores a press while a flow runs, also a second press before
 * React renders, and `running` names the pressed control until its flow is over. Used by the start flow, the cards of
 * one's own and another person's session, and the parallel list. While `isBlocked`, presses are ignored. `isBusy` is true
 * for both reasons, for controls that must not offer a press that would be ignored.
 */
export function useSessionFlow<Control extends string>(isBlocked = false) {
  const isRunning = useRef(false);
  const [running, setRunning] = useState<Control | null>(null);

  const run = useCallback(
    async (control: Control, flow: () => Promise<unknown>) => {
      if (isRunning.current || isBlocked) return;
      isRunning.current = true;
      setRunning(control);
      try {
        await flow();
      } finally {
        isRunning.current = false;
        setRunning(null);
      }
    },
    [isBlocked],
  );

  return { run, running, isBusy: isBlocked || running !== null };
}
