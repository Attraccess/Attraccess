// What a person should know beside the state: the loaded material, faults and why nothing can be controlled.
// An unreachable printer gets a note saying so instead of what was last heard from it.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { isRunning, localized } from '../shared/format';
import { ColorDot } from '../shared/ColorDot';
import { HelpLink } from '../shared/HelpLink';
import { slotName } from '../shared/slotName';

export function PrinterNotes({ view }: { view: MachineView }) {
  const { t, language } = usePrinterTranslations();
  const loaded = view.materials.filter((slot) => slot.loaded);
  const { control, hasSession, mayStartSession } = view.rights;
  return (
    <>
      {view.starting && (
        <p className="pr:text-sm" role="status" data-cy="printers-starting">
          {t(view.starting === 'unconfirmed' ? 'card.unconfirmed' : 'card.starting')}
        </p>
      )}
      {!view.online && (
        <p className="pr:text-sm pr:text-muted" data-cy="printers-unreachable">
          {t('card.unreachable')}
        </p>
      )}
      {view.online && !isRunning(view.state) && loaded.length > 0 && (
        <ul
          className="pr:flex pr:flex-wrap pr:gap-x-4 pr:gap-y-1 pr:text-sm pr:text-muted"
          aria-label={t('card.loaded')}
        >
          {loaded.map((slot) => (
            <li key={slot.slot} className="pr:flex pr:items-center pr:gap-1.5">
              <ColorDot color={slot.color} />
              {slotName(slot.name, t)}: {slot.type ?? t('card.unknownMaterial')}
            </li>
          ))}
        </ul>
      )}
      {/* The API drops the faults of an unreachable printer, except why it is not connected to (certificate). */}
      {view.faults.map((fault) => (
        <StatusAlert
          key={fault.text.en}
          status={fault.severity === 'serious' ? 'danger' : 'warning'}
          title={localized(fault.text, language)}
        >
          <HelpLink url={fault.url} />
        </StatusAlert>
      ))}
      {view.online && !view.controllable && (control || hasSession || mayStartSession) && (
        <p className="pr:text-sm pr:text-muted">{t('card.statusOnly')}</p>
      )}
    </>
  );
}
