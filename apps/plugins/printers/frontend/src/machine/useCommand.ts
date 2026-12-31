import { useState } from 'react';
import { sendCommand } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';

type Command = 'pause' | 'resume' | 'cancel' | 'light';

/** Sends pause, resume, cancel and light to a printer, and keeps why one failed. */
export function useCommand(printerId: number, onDone: () => unknown) {
  const { language } = usePrinterTranslations();
  const [busy, setBusy] = useState<Command | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = async (action: Command, on?: boolean) => {
    setBusy(action);
    try {
      await sendCommand(printerId, action, on);
      await onDone();
    } catch (failure) {
      setError(errorText(failure, language));
    } finally {
      setBusy(null);
    }
  };
  return { send, busy, error, clearError: () => setError(null) };
}
