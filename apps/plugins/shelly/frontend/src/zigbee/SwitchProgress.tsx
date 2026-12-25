import { Button, SelectableCardList } from '@attraccess/plugins-frontend-ui';
import { Spinner } from '@heroui/react';
import { useShellyTranslations } from '../i18n';
import type { SwitchStep } from './switchRun';
import type { SwitchRun } from './useSwitchRun';

const STEPS = ['pairing', 'enabling', 'joining', 'linking', 'converting'] as const;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

interface Props {
  name: string;
  step: SwitchStep;
  run: SwitchRun;
}

export function SwitchProgress({ name, step, run }: Props) {
  const { t } = useShellyTranslations();
  const current = STEPS.indexOf(step);
  return (
    <div className="sh:flex sh:flex-col sh:items-start sh:gap-3" data-cy="shelly-zigbee-progress">
      <h3 className="sh:font-medium">{t('zigbee.switching', { name })}</h3>
      <ol className="sh:flex sh:flex-col sh:gap-1">
        {STEPS.map((entry, index) => (
          <li key={entry} className="sh:flex sh:items-center sh:gap-2">
            {index < current ? '✓' : index === current ? <Spinner size="sm" /> : '○'}
            <span className={index > current ? 'sh:text-muted' : ''}>{t(`zigbee.steps.${entry}`)}</span>
          </li>
        ))}
      </ol>
      {step === 'joining' && (
        <>
          {run.remaining !== null && run.remaining > 0 && <p>{t('zigbee.openFor', { time: clock(run.remaining) })}</p>}
          {run.candidates.length > 0 && (
            <>
              <p>{t('zigbee.candidates')}</p>
              <SelectableCardList
                aria-label={t('zigbee.candidates')}
                items={run.candidates}
                getItemId={(device) => device.deviceId}
                getItemTextValue={(device) => device.name}
                renderItem={(device) => (
                  <span className="sh:wrap-anywhere">
                    {[device.manufacturer, device.model, device.deviceId].filter(Boolean).join(' · ')}
                  </span>
                )}
                selectionMode="single"
                selectedId={null}
                onSelectionChange={(id) => id !== null && run.choose(String(id))}
              />
            </>
          )}
          <Button variant="secondary" isPending={run.stopping} onPress={run.stop}>
            {t('zigbee.stop')}
          </Button>
        </>
      )}
    </div>
  );
}
