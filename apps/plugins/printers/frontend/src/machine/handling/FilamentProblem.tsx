import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { localized } from '../../shared/format';
import { OperateButton } from './OperateButton';
import type { Operate } from './useOperate';

/** The printer stopped over the filament: what it says, and the answers it waits for. */
export function FilamentProblem({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t, language } = usePrinterTranslations();
  const { problem } = view.filament;
  if (!problem) return null;
  return (
    <StatusAlert status="warning" role="alert" title={t('filament.problem')} data-cy="printers-filament-problem">
      <div className="pr:flex pr:flex-col pr:gap-3">
        {problem.advice && <p>{localized(problem.advice, language)}</p>}
        {problem.text && <p className={problem.advice && 'pr:text-sm pr:text-muted'}>{problem.text}</p>}
        {problem.url && (
          <a className="pr:underline" href={problem.url} target="_blank" rel="noreferrer noopener">
            {t('card.faultHelp')}
          </a>
        )}
        {problem.answers.length > 0 && (
          <div className="pr:flex pr:flex-wrap pr:gap-2">
            {problem.answers.map((action, index) => (
              <OperateButton
                key={action}
                operate={operate}
                name={action}
                variant={index === 0 ? 'primary' : undefined}
                operations={[{ action }]}
              >
                {t(`filament.${action}`)}
              </OperateButton>
            ))}
          </div>
        )}
      </div>
    </StatusAlert>
  );
}
