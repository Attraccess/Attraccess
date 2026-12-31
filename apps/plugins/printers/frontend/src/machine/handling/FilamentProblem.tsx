import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import type { MachineView } from '../../api';
import { usePrinterTranslations } from '../../i18n';
import { OperateButton } from './OperateButton';
import type { Operate } from './useOperate';

/** The printer stopped over the filament: what it says, and the answers it waits for. */
export function FilamentProblem({ view, operate }: { view: MachineView; operate: Operate }) {
  const { t } = usePrinterTranslations();
  const { problem } = view.filament;
  if (!problem) return null;
  return (
    <StatusAlert status="warning" role="alert" title={t('filament.problem')} data-cy="printers-filament-problem">
      <div className="pr:flex pr:flex-col pr:gap-3">
        {problem.text && <p>{problem.text}</p>}
        {problem.url && (
          <a className="pr:underline" href={problem.url} target="_blank" rel="noreferrer noopener">
            {t('card.faultHelp')}
          </a>
        )}
        {problem.code === 'waiting' && view.capabilities.includes('filament-retry') && (
          <div className="pr:flex pr:flex-wrap pr:gap-2">
            <OperateButton operate={operate} name="retry" variant="primary" operations={[{ action: 'retry' }]}>
              {t('filament.retry')}
            </OperateButton>
            <OperateButton operate={operate} name="done" operations={[{ action: 'done' }]}>
              {t('filament.done')}
            </OperateButton>
          </div>
        )}
      </div>
    </StatusAlert>
  );
}
