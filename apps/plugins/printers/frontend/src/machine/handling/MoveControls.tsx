// Home and move the axes, after somebody said that nothing is in the way.
import { useState } from 'react';
import { Checkbox } from '@heroui/react';
import { HouseIcon } from 'lucide-react';
import { AXES, MAX_Z_STEP, MOVE_STEPS, stepsOf, type Axis } from '../../../../shared/filament/limits';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { AmountChoice } from './AmountChoice';
import { isFree, isWorking } from './canHandle';
import { OperateButton } from './OperateButton';
import type { Operate } from './useOperate';

/** What moves towards minus and towards plus, as a person in front of the printer sees it. */
function directions(axis: Axis, bedAxis: MachineView['bedAxis']): [string, string] {
  if (axis === 'x') return ['headLeft', 'headRight'];
  if (axis === 'y') return bedAxis === 'y' ? ['bedBack', 'bedFront'] : ['headFront', 'headBack'];
  if (bedAxis === 'z') return ['bedUp', 'bedDown'];
  return bedAxis === 'y' ? ['headDown', 'headUp'] : ['closer', 'apart'];
}

export function MoveControls({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t } = usePrinterTranslations();
  const [clear, setClear] = useState(false);
  const [step, setStep] = useState<number>(MOVE_STEPS[0]);
  if (!view.capabilities.includes('move')) return null;
  const locked = !clear || isWorking(view);
  return (
    <section className="pr:flex pr:flex-col pr:gap-3" data-cy="printers-move">
      <h3 className="pr:text-sm pr:font-medium">{t('machine.movement')}</h3>
      {!isFree(view) ? (
        <p className="pr:text-sm pr:text-muted">{t('machine.notPaused')}</p>
      ) : (
        <>
          <Checkbox isSelected={clear} onChange={setClear} data-cy="printers-move-clear">
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              {t('machine.clear')}
            </Checkbox.Content>
          </Checkbox>
          <div>
            <OperateButton operate={operate} name="home" isDisabled={locked} operations={[{ action: 'home' }]}>
              <HouseIcon className="pr:size-4" /> {t('machine.home')}
            </OperateButton>
          </div>
          {view.homed === false && <p className="pr:text-sm pr:text-muted">{t('machine.notHomed')}</p>}
          <AmountChoice
            label={t('machine.step')}
            value={step}
            options={MOVE_STEPS}
            onChange={setStep}
            dataCy="printers-move-step"
          />
          <div className="pr:grid pr:grid-cols-2 pr:gap-2">
            {AXES.flatMap((axis) =>
              directions(axis, view.bedAxis).map((label, at) => (
                <OperateButton
                  key={label}
                  operate={operate}
                  fullWidth
                  name={`move-${axis}-${at ? 'plus' : 'minus'}`}
                  isDisabled={locked || view.homed === false || !stepsOf(axis).includes(step)}
                  operations={[{ action: 'move', axis, millimetres: at ? step : -step }]}
                >
                  {t(`machine.${label}`)}
                </OperateButton>
              )),
            )}
          </div>
          {step > MAX_Z_STEP && <p className="pr:text-sm pr:text-muted">{t('machine.zStep', { max: MAX_Z_STEP })}</p>}
        </>
      )}
    </section>
  );
}
