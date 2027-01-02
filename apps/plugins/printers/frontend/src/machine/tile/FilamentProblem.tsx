// What is wrong with the filament and what to do about it.
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { localized } from '../../shared/format';
import { HelpLink } from '../../shared/HelpLink';

export function FilamentProblem({
  problem,
  isElsewhere,
}: {
  problem: NonNullable<MachineView['filament']['problem']>;
  /** It is answered at the printer itself. */
  isElsewhere: boolean;
}) {
  const { t, language } = usePrinterTranslations();
  return (
    <div role="alert" data-cy="printers-filament-problem">
      <p className="pr:font-semibold">{t('filament.problem')}</p>
      {problem.advice && <p>{localized(problem.advice, language)}</p>}
      {isElsewhere && <p>{t('filament.answerThere')}</p>}
      {problem.text && (
        <p className={problem.advice && 'pr:text-[13px] pr:text-muted'}>{localized(problem.text, language)}</p>
      )}
      {problem.url && (
        <p className="pr:text-[13px]">
          <HelpLink url={problem.url} />
        </p>
      )}
    </div>
  );
}
