import type { FilamentChange } from '../../../../shared/filament/change';
import { usePrinterTranslations } from '../../i18n';

const LOOK = {
  done: 'pr:border-accent',
  now: 'pr:border-warning pr:font-semibold pr:text-foreground',
  next: 'pr:border-default',
} as const;

/** Where the printer is in a change of filament. */
export function ChangeSteps({ change }: { change: FilamentChange }) {
  const { t } = usePrinterTranslations();
  return (
    <ol className="pr:mt-1.5 pr:flex pr:gap-1 pr:@lg:gap-1.5" data-cy="printers-change-steps">
      {change.steps.map((step, index) => {
        const state = index < change.current ? 'done' : index === change.current ? 'now' : 'next';
        return (
          <li
            key={step}
            aria-current={state === 'now' ? 'step' : undefined}
            className={`pr:min-w-0 pr:flex-auto pr:truncate pr:border-t-4 pr:pt-1 pr:text-xs pr:@lg:flex-1 pr:@lg:text-[13px] pr:text-muted ${LOOK[state]}`}
          >
            {t(`filament.short.${step}`)}
          </li>
        );
      })}
    </ol>
  );
}
