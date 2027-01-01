// What the filament has to do with the print: the printer needs help with it, or nothing prints while it is moved.
import { isChanging, isFree, isMoving } from '../../../../shared/machine/canHandle';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';

/** The key of the hint; null when there is nothing to say. While it prints, a printer changes filament by itself. */
function hintOf(view: MachineView): string | null {
  const { operation, problem } = view.filament;
  if (!view.online) return null;
  if (problem) return 'card.filamentNeedsHelp';
  const isPaused = view.state === 'paused';
  if (!operation || !isChanging(view) || !(isPaused || isFree(view))) return null;
  if (!isMoving(view)) return 'machine.busyNow';
  return isPaused ? 'card.resumeLater' : 'card.busyWithFilament';
}

export function FilamentHint({ view }: { view: MachineView }) {
  const { t } = usePrinterTranslations();
  const hint = hintOf(view);
  return (
    <p role="status" className="pr:text-sm pr:text-muted pr:empty:hidden">
      {hint && t(hint)}
    </p>
  );
}
