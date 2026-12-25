// What a person should know beside the state: the loaded material, faults and why nothing can be controlled.
import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { MachineView } from '../api';
import { usePrinterTranslations } from '../i18n';
import { isRunning } from '../shared/format';

export function PrinterNotes({ view }: { view: MachineView }) {
  const { t } = usePrinterTranslations();
  const loaded = view.materials.filter((slot) => slot.loaded);
  return (
    <>
      {!isRunning(view.state) && view.online && loaded.length > 0 && (
        <p className="pr:text-sm pr:text-muted">
          {t('card.loaded', {
            materials: loaded.map((slot) => slot.type ?? t('card.unknownMaterial')).join(', '),
          })}
        </p>
      )}
      {view.faults.map((fault) => (
        <StatusAlert key={fault.text} status={fault.severity === 'serious' ? 'danger' : 'warning'} title={fault.text}>
          {fault.url && (
            <a className="pr:underline" href={fault.url} target="_blank" rel="noreferrer noopener">
              {t('card.faultHelp')}
            </a>
          )}
        </StatusAlert>
      ))}
      {view.online && !view.controllable && view.rights.control && (
        <p className="pr:text-sm pr:text-muted">{t('card.statusOnly')}</p>
      )}
    </>
  );
}
