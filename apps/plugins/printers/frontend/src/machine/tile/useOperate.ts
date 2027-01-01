import { useRef, useState } from 'react';
import { operatePrinter, type PrinterOperation } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { errorText } from '../../shared/errorText';

type Run = (key: string, ...operations: PrinterOperation[]) => Promise<boolean>;

export interface Operate {
  /** Sends the commands one after the other; false when one was refused. A second press meanwhile does nothing. */
  run: Run;
  /** As `run`, but waits for what is being sent: switching a heater off must not get lost. The last press counts. */
  runNext: Run;
  /** The `key` of what is being sent. */
  busy: string | null;
  error: string | null;
  clearError: () => void;
}

/** Sends the commands for filament, heat and movement, each one once. */
export function useOperate(printerId: number, onDone: () => unknown): Operate {
  const { language } = usePrinterTranslations();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The state is a render late: two quick presses would both see it empty.
  const sending = useRef<{ key: string; work: Promise<boolean> } | null>(null);
  const next = useRef<string | null>(null);
  const send = async (key: string, operations: PrinterOperation[]): Promise<boolean> => {
    setBusy(key);
    try {
      for (const operation of operations) await operatePrinter(printerId, operation);
      return true;
    } catch (failure) {
      setError(errorText(failure, language));
      return false;
    } finally {
      sending.current = null;
      setBusy(null);
      void onDone();
    }
  };
  const run: Run = async (key, ...operations) => {
    if (sending.current || !operations.length) return false;
    const work = send(key, operations);
    sending.current = { key, work };
    return work;
  };
  const runNext: Run = async (key, ...operations) => {
    if (sending.current?.key === key) return false;
    next.current = key;
    while (sending.current) await sending.current.work;
    if (next.current !== key) return false;
    next.current = null;
    return run(key, ...operations);
  };
  return { run, runNext, busy, error, clearError: () => setError(null) };
}
