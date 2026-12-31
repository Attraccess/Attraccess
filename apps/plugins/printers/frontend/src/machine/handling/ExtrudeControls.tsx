// Push filament through the nozzle or pull it back.
import { useState } from 'react';
import { EXTRUDE_LENGTHS, MIN_EXTRUDE_CELSIUS } from '../../../../shared/filament/limits';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { AmountChoice } from './AmountChoice';
import { isWorking } from './canHandle';
import { OperateButton } from './OperateButton';
import type { Operate } from './useOperate';

export function ExtrudeControls({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t } = usePrinterTranslations();
  const [amount, setAmount] = useState<number>(EXTRUDE_LENGTHS[0]);
  if (!view.capabilities.includes('extrude')) return null;
  const cold = (view.temperatures?.nozzle ?? 0) < MIN_EXTRUDE_CELSIUS;
  const isDisabled = cold || isWorking(view);
  return (
    <section className="pr:flex pr:flex-col pr:gap-3" data-cy="printers-extrude">
      <h3 className="pr:text-sm pr:font-medium">{t('machine.extrusion')}</h3>
      <AmountChoice
        label={t('machine.amount')}
        value={amount}
        options={EXTRUDE_LENGTHS}
        onChange={setAmount}
        dataCy="printers-extrude-amount"
      />
      <div className="pr:flex pr:flex-wrap pr:gap-2">
        <OperateButton
          operate={operate}
          name="extrude"
          isDisabled={isDisabled}
          operations={[{ action: 'extrude', millimetres: amount }]}
        >
          {t('machine.extrude')}
        </OperateButton>
        <OperateButton
          operate={operate}
          name="retract"
          isDisabled={isDisabled}
          operations={[{ action: 'extrude', millimetres: -amount }]}
        >
          {t('machine.retract')}
        </OperateButton>
      </div>
      {cold && <p className="pr:text-sm pr:text-muted">{t('machine.cold', { min: MIN_EXTRUDE_CELSIUS })}</p>}
    </section>
  );
}
