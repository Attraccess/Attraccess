// Always about the filament in the print head and nothing else: what it is, a change of it, or what is wrong with it.
import type { ReactNode } from 'react';
import { changeOf } from '../../../../shared/filament/change';
import { isReady } from '../../../../shared/machine/canHandle';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { ChangeStatus } from './ChangeStatus';
import { FilamentProblem } from './FilamentProblem';
import { LoadedFilament } from './LoadedFilament';
import { Nozzle } from './Nozzle';
import { OperateButton } from './OperateButton';
import type { Operate } from './useOperate';

export function LoadedBar({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t } = usePrinterTranslations();
  const { materials, filament } = view;
  const { operation, problem } = filament;
  const active = materials.find((slot) => slot.active) ?? null;
  const inCharge = view.rights.control && view.controllable;

  let shown = active;
  let content: ReactNode;
  let actions: ReactNode = null;
  if (problem) {
    // Some printers take the answer only on their own screen.
    const takesAnswers = view.capabilities.includes('filament-retry');
    const answers = inCharge && takesAnswers ? problem.answers : [];
    content = <FilamentProblem problem={problem} isElsewhere={problem.answers.length > 0 && !takesAnswers} />;
    // The answer that goes on stands last, where the hand expects it.
    actions = [...answers].reverse().map((action) => (
      <OperateButton
        key={action}
        operate={operate}
        name={action}
        variant={action === answers[0] ? 'primary' : 'secondary'}
        operations={[{ action }]}
      >
        {t(`filament.${action}`)}
      </OperateButton>
    ));
  } else if (operation) {
    const change = changeOf(operation, materials);
    const slot = materials.find((item) => item.slot === operation.slot) ?? (change.kind === 'unload' ? active : null);
    shown = change.kind === 'load' ? slot : active;
    content = <ChangeStatus change={change} slot={slot} step={operation.step} />;
  } else content = <LoadedFilament view={view} inCharge={inCharge} />;
  // A problem without answers of its own is over as soon as somebody tries something else.
  if (
    !problem?.answers.length &&
    !operation &&
    inCharge &&
    view.capabilities.includes('load') &&
    (active || !materials.length)
  )
    actions = (
      <OperateButton operate={operate} name="unload" isDisabled={!isReady(view)} operations={[{ action: 'unload' }]}>
        {t('filament.unload')}
      </OperateButton>
    );

  return (
    <div
      className={`pr:flex pr:min-h-17 pr:flex-wrap pr:items-center pr:gap-x-3 pr:gap-y-2 pr:rounded-3xl pr:bg-surface-secondary pr:px-3 pr:py-2.5 pr:text-sm pr:outline-none pr:focus-visible:ring-2 pr:focus-visible:ring-focus ${problem ? 'pr:border-l-4 pr:border-warning' : ''}`}
      tabIndex={-1}
      data-cy="printers-loaded"
    >
      <Nozzle color={shown?.color ?? null} isLoaded={!!shown} />
      <div className="pr:min-w-40 pr:flex-1" role={problem ? undefined : 'status'}>
        {content}
      </div>
      {actions && <div className="pr:ml-auto pr:flex pr:flex-wrap pr:gap-2 pr:empty:hidden">{actions}</div>}
    </div>
  );
}
