// Why a person sees no controls: a session is missing, or the printer settings allow members nothing more.
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { isRunning } from '../shared/format';

/** The key of the hint, or null when there is nothing to say. A printer that only reports has a note of its own. */
function hintOf({ rights, online, controllable, state }: MachineView): string | null {
  if (online && !controllable) return null;
  if (!rights.hasSession) {
    if (!rights.mayStartSession || rights.sessionHelps === false) return null;
    return rights.manager ? 'card.startNeedsSession' : 'card.needSession';
  }
  if (rights.control) return null;
  // Also true for somebody who may control the printer, but not the print of another person.
  if (online && isRunning(state)) return 'card.noControl';
  return rights.start ? null : 'card.watchOnly';
}

export function SessionHint({ view }: { view: MachineView }) {
  const { t } = usePrinterTranslations();
  const hint = hintOf(view);
  return hint && <p className="pr:text-sm pr:text-muted">{t(hint)}</p>;
}
