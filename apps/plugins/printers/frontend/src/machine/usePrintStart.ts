import { useState } from 'react';
import { startPrint, type MachineView, type MaterialSlot, type Plate, type PrinterFile } from '../api';
import { filamentsToMap, offeredSlots, suggestedSlot } from './materialChoice';
import { useAutomaticEnd } from './useAutomaticEnd';

/** What is to be answered before a file is printed. */
export interface PrintStart {
  chosen: Plate | null;
  onPlate: (plate: number) => void;
  /** The filaments that need a slot, the slots there are and the one each filament takes. */
  used: Plate['filaments'];
  slots: MaterialSlot[];
  slotOf: (index: number) => number | undefined;
  onMap: (index: number, slot: number) => void;
  /** When the running session ends by itself. */
  endsAt: Date | null;
  bedConfirmed: boolean;
  onBed: (confirmed: boolean) => void;
  /** Everything is answered. */
  isReady: boolean;
  isSending: boolean;
  /** Why the last start was refused. */
  error: unknown;
  setError: (error: unknown) => void;
  /** Forgets the answers, for another file. */
  reset: () => void;
  /** Sends the file to the printer; `onStarted` still belongs to it, so nothing changes under the person until then. */
  send: (onStarted: () => unknown) => Promise<void>;
}

/** Starting a print of `file`. Shared by the print dialog of a resource (PrintFileDialog) and that of the slicer. */
export function usePrintStart(resourceId: number, view: MachineView, file: PrinterFile | null): PrintStart {
  const [plate, setPlate] = useState<number | null>(null);
  const [mapping, setMapping] = useState<Record<number, number>>({});
  const [bedConfirmed, setBedConfirmed] = useState(false);
  const [isSending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const endsAt = useAutomaticEnd(resourceId, view.rights.hasSession);
  const chosen = file?.plates.find((item) => item.plate === plate) ?? file?.plates[0] ?? null;
  const slots = offeredSlots(view);
  const used = filamentsToMap(chosen, slots);
  const slotOf = (index: number) => mapping[index] ?? suggestedSlot(chosen, used, slots, index);
  const isMapped = used.every((filament) => slotOf(filament.index) !== undefined);

  const send = async (onStarted: () => unknown) => {
    if (!file || !chosen || isSending) return;
    setSending(true);
    setError(null);
    try {
      const length = used.length ? Math.max(...used.map((filament) => filament.index)) + 1 : 0;
      await startPrint(view.printerId, {
        fileId: file.id,
        plate: chosen.plate,
        bedConfirmed,
        ...(length ? { materialMapping: Array.from({ length }, (_, index) => slotOf(index) ?? -1) } : {}),
      });
      await onStarted();
    } catch (failure) {
      setError(failure);
    } finally {
      setSending(false);
    }
  };

  return {
    chosen,
    onPlate: (next) => {
      setPlate(next);
      setMapping({});
    },
    used,
    slots,
    slotOf,
    onMap: (index, slot) => setMapping((current) => ({ ...current, [index]: slot })),
    endsAt,
    bedConfirmed,
    onBed: setBedConfirmed,
    isReady: !!chosen && bedConfirmed && isMapped,
    isSending,
    error,
    setError,
    reset: () => {
      setPlate(null);
      setMapping({});
      setBedConfirmed(false);
      setError(null);
    },
    send,
  };
}
