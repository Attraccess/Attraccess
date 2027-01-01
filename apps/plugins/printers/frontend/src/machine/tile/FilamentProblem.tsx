// What is wrong with the filament and what to do about it.
import { faultText } from '../../../../shared/machine/faultText';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { localized } from '../../shared/format';

export function FilamentProblem({ problem }: { problem: NonNullable<MachineView['filament']['problem']> }) {
  const { t, language } = usePrinterTranslations();
  return (
    <div role="alert" data-cy="printers-filament-problem">
      <p className="pr:font-semibold">{t('filament.problem')}</p>
      {problem.advice && <p>{localized(problem.advice, language)}</p>}
      {problem.text && (
        <p className={problem.advice && 'pr:text-[13px] pr:text-muted'}>{faultText(language, problem.text)}</p>
      )}
      {problem.url && (
        <a className="pr:text-[13px] pr:underline" href={problem.url} target="_blank" rel="noreferrer noopener">
          {t('card.faultHelp')}
        </a>
      )}
    </div>
  );
}
