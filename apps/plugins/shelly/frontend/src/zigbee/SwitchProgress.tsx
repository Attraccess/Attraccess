import { Button } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { CheckIcon, CircleIcon } from 'lucide-react';
import { useShellyTranslations } from '../i18n';
import { ChooseShelly } from './ChooseShelly';
import { StepHeading } from './StepHeading';
import type { SwitchStep } from './switchRun';
import type { SwitchRun } from './useSwitchRun';

const STEPS = ['pairing', 'enabling', 'joining', 'linking', 'converting'] as const;
const SIGNS = {
  done: <CheckIcon className="sh:h-4 sh:w-4" />,
  running: <Spinner size="sm" />,
  waiting: <CircleIcon className="sh:h-4 sh:w-4" />,
};

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

interface Props {
  name: string;
  step: SwitchStep;
  run: SwitchRun;
}

/**
 * The steps with their state. One status line announces the current one to screen readers; the list and the time left
 * are not live, so a change is read once.
 */
export function SwitchProgress({ name, step, run }: Props) {
  const { t } = useShellyTranslations();
  const current = STEPS.indexOf(step);
  const asks = step === 'joining' && run.candidates.length > 0;
  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3" data-cy="shelly-zigbee-progress">
      <StepHeading>{t('zigbee.switching', { name })}</StepHeading>
      <p role="status" className="sh:sr-only" data-cy="shelly-zigbee-current">
        {asks ? t('zigbee.candidates') : t('zigbee.current', { step: t(`zigbee.steps.${step}`) })}
      </p>
      <ol className="sh:flex sh:flex-col sh:gap-1">
        {STEPS.map((entry, index) => {
          const state = index < current ? 'done' : index === current ? 'running' : 'waiting';
          return (
            <li key={entry} className="sh:flex sh:items-center sh:gap-2" data-state={state}>
              <span aria-hidden>{SIGNS[state]}</span>
              <span className={state === 'waiting' ? 'sh:text-muted' : ''}>{t(`zigbee.steps.${entry}`)}</span>
              <span className="sh:sr-only">{t(`zigbee.state.${state}`)}</span>
            </li>
          );
        })}
      </ol>
      <p className="sh:text-sm sh:text-muted">{t('zigbee.keepOpen')}</p>
      {step === 'joining' && (
        <>
          {run.remaining !== null && run.remaining > 0 && <p>{t('zigbee.openFor', { time: clock(run.remaining) })}</p>}
          {asks && <ChooseShelly devices={run.candidates} confirmedId={run.chosen} onConfirm={run.choose} />}
          <Button variant="secondary" isPending={run.stopping} onPress={run.stop}>
            {t('zigbee.stop')}
          </Button>
        </>
      )}
    </div>
  );
}
