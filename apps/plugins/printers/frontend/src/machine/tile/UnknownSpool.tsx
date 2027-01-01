import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { isReady } from '../../../../shared/machine/canHandle';
import { OperateButton } from './OperateButton';
import { Spool } from './Spool';
import type { Operate } from './useOperate';

/** The one spool of a printer that loads filament but tells nothing about it. */
export function UnknownSpool({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t } = usePrinterTranslations();
  return (
    <div className="pr:mx-auto pr:flex pr:w-28 pr:flex-col pr:items-center pr:pt-9">
      <Spool color={null} className="pr:my-0.5 pr:w-18" />
      {view.rights.control && view.controllable && (
        <OperateButton
          operate={operate}
          name="load"
          className="pr:mt-1.5"
          isDisabled={!isReady(view)}
          operations={[{ action: 'load' }]}
        >
          {t('filament.load')}
        </OperateButton>
      )}
    </div>
  );
}
