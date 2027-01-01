// One heater: how warm it is, how warm it shall be, and the target to step or type.
import { useEffect, useState } from 'react';
import { NumberField } from '@heroui/react';
import { Button } from '@attraccess/plugins-frontend-ui';
import { HeaterIcon, MinusIcon, PlusIcon, ThermometerIcon } from 'lucide-react';
import { heatRange, mayHeat, type Heater } from '../../../../shared/filament/limits';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import type { Operate } from './useOperate';

const STEP = 5;
/** Several quick presses are one command. */
const SEND_AFTER_MS = 700;
/** The printer reports the new target a moment later; until then the chosen one stays. */
const SETTLES_WITHIN_MS = 4000;
const WARM_CELSIUS = 50;

interface Range {
  min: number;
  max: number;
}

/** Below the lowest temperature a heater is off, so a step leaps over what would be refused. */
function stepped(from: number, by: number, { min, max }: Range): number {
  const next = from + by;
  if (next >= min) return Math.min(max, next);
  return by > 0 ? min : 0;
}

export function HeaterRow({
  view,
  heater,
  operate,
  isDisabled,
}: {
  view: MachineView;
  heater: Heater;
  operate: Operate;
  isDisabled: boolean;
}) {
  const { t } = usePrinterTranslations();
  const [draft, setDraft] = useState<{ celsius: number; isSent: boolean } | null>(null);
  const [isRefused, setIsRefused] = useState(false);
  const now = view.temperatures?.[heater] ?? null;
  const target = Math.round(view.temperatures?.[`${heater}Target`] ?? 0);
  const range = heatRange(heater, view.maxTemperatures[heater]);
  const shown = draft?.celsius ?? target;
  const name = t(`machine.${heater}`);
  const { run, busy } = operate;

  useEffect(() => {
    if (!draft || draft.isSent || busy !== null) return;
    const { celsius } = draft;
    const timer = setTimeout(() => {
      const forget = () => setDraft((current) => (current?.celsius === celsius ? null : current));
      void run(`heat-${heater}`, { action: 'temperature', heater, celsius }).then((done) => {
        if (!done) return forget();
        setDraft((current) => (current?.celsius === celsius ? { celsius, isSent: true } : current));
        setTimeout(forget, SETTLES_WITHIN_MS);
      });
    }, SEND_AFTER_MS);
    return () => clearTimeout(timer);
    // `run` is new with every render and does the same.
  }, [draft, busy, heater]);
  if (draft?.isSent && draft.celsius === target) setDraft(null);

  const choose = (celsius: number) => {
    setIsRefused(false);
    setDraft({ celsius, isSent: false });
  };
  /** A slip of the finger must not heat to the limit: what is out of range is not taken. */
  const type = (typed: number) => {
    const isValid = mayHeat(heater, typed, view.maxTemperatures[heater]);
    if (isValid) return choose(typed);
    setIsRefused(!Number.isNaN(typed));
    setDraft(null);
  };

  const Icon = heater === 'bed' ? HeaterIcon : ThermometerIcon;
  return (
    <div className="pr:flex pr:flex-wrap pr:items-center pr:gap-x-3 pr:gap-y-1" data-cy={`printers-heater-${heater}`}>
      <span className="pr:flex pr:w-20 pr:items-center pr:gap-2">
        <Icon className="pr:size-4 pr:shrink-0" aria-hidden /> {name}
      </span>
      <span className="pr:w-26 pr:tabular-nums" data-cy={`printers-heat-now-${heater}`}>
        <span
          className={`pr:text-lg pr:font-semibold ${(now ?? 0) > WARM_CELSIUS ? 'pr:text-warning-soft-foreground' : ''}`}
        >
          {now === null ? '–' : `${Math.round(now)}°`}
        </span>{' '}
        <span className="pr:text-muted">/ {target ? `${target}°` : t('machine.offTarget')}</span>
      </span>
      <div className="pr:flex pr:items-center pr:gap-1">
        <Button
          isIconOnly
          variant="secondary"
          aria-label={t('machine.cooler', { heater: name })}
          isDisabled={isDisabled || shown === 0}
          onPress={() => choose(stepped(shown, -STEP, range))}
          data-cy={`printers-cooler-${heater}`}
        >
          <MinusIcon className="pr:size-4" />
        </Button>
        <NumberField
          className="pr:w-24"
          variant="secondary"
          aria-label={t('machine.target', { heater: name })}
          value={shown}
          onChange={type}
          minValue={0}
          isInvalid={isRefused}
          isDisabled={isDisabled}
          formatOptions={{ style: 'unit', unit: 'celsius', maximumFractionDigits: 0 }}
        >
          <NumberField.Group>
            <NumberField.Input className="pr:text-center" data-cy={`printers-heat-${heater}`} />
          </NumberField.Group>
        </NumberField>
        <Button
          isIconOnly
          variant="secondary"
          aria-label={t('machine.warmer', { heater: name })}
          isDisabled={isDisabled || shown >= range.max}
          onPress={() => choose(stepped(shown, STEP, range))}
          data-cy={`printers-warmer-${heater}`}
        >
          <PlusIcon className="pr:size-4" />
        </Button>
      </div>
      {isRefused && (
        <p role="alert" className="pr:w-full pr:text-[13px] pr:text-danger">
          {t('machine.heatRange', range)}
        </p>
      )}
    </div>
  );
}
