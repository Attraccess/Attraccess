import { useState } from 'react';
import { sendCommand } from '../api';

type Command = 'pause' | 'resume' | 'cancel' | 'light';

/** Sends pause, resume, cancel and light to a printer, and keeps why one failed. */
export function useCommand(printerId: number, onDone: () => unknown) {
  const [busy, setBusy] = useState<Command | null>(null);
  const [error, setError] = useState<unknown>(null);
  const send = async (action: Command, on?: boolean) => {
    setBusy(action);
    try {
      await sendCommand(printerId, action, on);
      await onDone();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(null);
    }
  };
  return { send, busy, error, clearError: () => setError(null) };
}
