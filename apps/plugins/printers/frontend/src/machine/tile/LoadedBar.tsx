// Always about the filament in the print head and nothing else: what it is, a change of it, or what is wrong with it.
import type { ReactNode } from 'react';
import { Spinner } from '@heroui/react';
import { changeOf } from '../../../../shared/filament/change';
import { slotLabel } from '../../../../shared/filament/layout';
import type { MachineView, MaterialSlot } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { localized } from '../../shared/format';
import { ChangeSteps } from './ChangeSteps';
import { isReady } from '../../../../shared/machine/canHandle';
import { Nozzle } from './Nozzle';
import { OperateButton } from './OperateButton';
import { materialText } from './slotText';
import type { Operate } from './useOperate';

const TITLE = { load: 'filament.loadingSlot', unload: 'filament.unloadingSlot' } as const;

export function LoadedBar({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t, language } = usePrinterTranslations();
  const { materials, filament } = view;
  const { operation, problem } = filament;
  const active = materials.filter((slot) => slot.active);
  const inCharge = view.rights.control && view.controllable;
  const named = (slot: MaterialSlot) => `${slotLabel(slot)}: ${materialText(slot, t)}`;

  let shown = active[0] ?? null;
  let content: ReactNode;
  let actions: ReactNode = null;
  if (problem) {
    const answers = inCharge ? problem.answers : [];
    content = (
      <div role="alert" data-cy="printers-filament-problem">
        <p className="pr:font-semibold">{t('filament.problem')}</p>
        {problem.advice && <p>{localized(problem.advice, language)}</p>}
        {problem.text && <p className={problem.advice && 'pr:text-[13px] pr:text-muted'}>{problem.text}</p>}
        {problem.url && (
          <a className="pr:text-[13px] pr:underline" href={problem.url} target="_blank" rel="noreferrer noopener">
            {t('card.faultHelp')}
          </a>
        )}
      </div>
    );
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
    const slot = materials.find((item) => item.slot === operation.slot) ?? (change.kind === 'unload' ? shown : null);
    shown = slot ?? shown;
    const title =
      change.kind !== 'other' && slot
        ? t(TITLE[change.kind], { slot: `${slotLabel(slot)}, ${materialText(slot, t)}` })
        : [t(`filament.steps.${operation.step}`), slot && slotLabel(slot)].filter(Boolean).join(' · ');
    content = (
      <div role="status" data-cy="printers-filament-progress">
        <p className="pr:flex pr:items-center pr:gap-2 pr:font-semibold">
          {!change.steps.length && <Spinner size="sm" aria-hidden />}
          {title}
        </p>
        {change.steps.length > 0 && <ChangeSteps change={change} />}
      </div>
    );
  } else if (materials.length === 0) {
    content = <p className="pr:text-muted">{t('filament.notReported')}</p>;
  } else {
    content = active.length ? (
      <>
        <p className="pr:text-[13px] pr:text-muted">{t('filament.loadedNow')}</p>
        <p className="pr:font-semibold">{active.map(named).join(' · ')}</p>
      </>
    ) : (
      <>
        <p className="pr:font-semibold">{t('filament.nothingLoaded')}</p>
        {isReady(view) && view.capabilities.includes('load') && (
          <p className="pr:text-[13px] pr:text-muted">{t('filament.chooseLoad')}</p>
        )}
      </>
    );
    if (inCharge && !view.capabilities.includes('load'))
      content = (
        <>
          {content}
          <p className="pr:text-[13px] pr:text-muted">{t('filament.atThePrinter')}</p>
        </>
      );
  }
  if (!problem && !operation && inCharge && view.capabilities.includes('load') && (active.length || !materials.length))
    actions = (
      <OperateButton operate={operate} name="unload" isDisabled={!isReady(view)} operations={[{ action: 'unload' }]}>
        {t('filament.unload')}
      </OperateButton>
    );

  return (
    <div
      className={`pr:flex pr:min-h-17 pr:flex-wrap pr:items-center pr:gap-x-3 pr:gap-y-2 pr:rounded-3xl pr:bg-surface-secondary pr:px-3 pr:py-2.5 pr:text-sm ${problem ? 'pr:border-l-4 pr:border-warning' : ''}`}
      data-cy="printers-loaded"
    >
      <Nozzle color={shown?.color ?? null} isLoaded={!!shown} />
      <div className="pr:min-w-40 pr:flex-1">{content}</div>
      {actions && <div className="pr:ml-auto pr:flex pr:flex-wrap pr:gap-2 pr:empty:hidden">{actions}</div>}
    </div>
  );
}
