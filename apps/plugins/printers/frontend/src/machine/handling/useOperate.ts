import { useRef, useState } from 'react';
import { operatePrinter, type PrinterOperation } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { errorText } from '../../shared/errorText';

export interface Operate {
  /** Sends the commands one after the other; false when one was refused. A second press meanwhile does nothing. */
  run: (key: string, ...operations: PrinterOperation[]) => Promise<boolean>;
  /** The `key` of what is being sent. */
  busy: string | null;
  error: string | null;
  clearError: () => void;
}

/** Sends the commands of the filament and the movement dialog, each one once. */
export function useOperate(printerId: number, onDone: () => unknown): Operate {
  const { language } = usePrinterTranslations();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The state is a render late: two quick presses would both see it empty.
  const sending = useRef(false);
  const run: Operate['run'] = async (key, ...operations) => {
    if (sending.current) return false;
    sending.current = true;
    setBusy(key);
    try {
      for (const operation of operations) await operatePrinter(printerId, operation);
      return true;
    } catch (failure) {
      setError(errorText(failure, language));
      return false;
    } finally {
      sending.current = false;
      setBusy(null);
      void onDone();
    }
  };
  return { run, busy, error, clearError: () => setError(null) };
}
