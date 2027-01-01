// What a person should know beside the state: faults and why nothing can be controlled.
// An unreachable printer gets a note saying so instead of what was last heard from it.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { faultText } from '../../../shared/machine/faultText';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';

export function PrinterNotes({ view }: { view: MachineView }) {
  const { t, language } = usePrinterTranslations();
  const { control, hasSession, mayStartSession } = view.rights;
  return (
    <>
      {view.starting && (
        <p className="pr:text-sm" role="status" data-cy="printers-starting">
          {t('card.starting')}
        </p>
      )}
      {!view.online && (
        <p className="pr:text-sm pr:text-muted" data-cy="printers-unreachable">
          {t('card.unreachable')}
        </p>
      )}
      {/* The API drops the faults of an unreachable printer, except why it is not connected to (certificate). */}
      {view.faults.map((fault) => (
        <StatusAlert
          key={fault.text}
          status={fault.severity === 'serious' ? 'danger' : 'warning'}
          title={faultText(language, fault.text)}
        >
          {fault.url && (
            <a className="pr:underline" href={fault.url} target="_blank" rel="noreferrer noopener">
              {t('card.faultHelp')}
            </a>
          )}
        </StatusAlert>
      ))}
      {view.online && !view.controllable && (control || hasSession || mayStartSession) && (
        <p className="pr:text-sm pr:text-muted">{t('card.statusOnly')}</p>
      )}
    </>
  );
}
