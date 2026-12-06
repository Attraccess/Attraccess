import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import { codeOf, statusOf } from '../matterApi';
import { useMatterErrorText } from '../useMatterErrorText';
import type { CommandAvailability, CommandOutcomeView, CommandResultCode } from '../../../shared/profiles';
import type { CommandRunner } from './useCommandRunner';

const STATUS: Record<CommandResultCode, 'success' | 'warning' | 'danger'> = {
  confirmed: 'success',
  rejected: 'danger',
  not_sent: 'danger',
  contradicted: 'danger',
  unconfirmed: 'warning',
  uncertain: 'warning',
  sidecar_lost_after_acceptance: 'warning',
};

/** The text key of a command's phase or result. */
function outcomeKey(view: CommandOutcomeView): string {
  if (view.result === null) return `devices.commands.pending.${view.phase}`;
  if (view.result === 'uncertain') return `devices.commands.result.uncertain.${view.reason ?? 'timeout'}`;
  if (view.result === 'rejected' && !view.rejectedStatus) return 'devices.commands.result.rejectedWithoutStatus';
  return `devices.commands.result.${view.result}`;
}

/** The outcome of the last command of a capability, in plain words; above it a refusal or a missing answer. */
export function CommandOutcome({
  runner,
  commands,
}: Readonly<{ runner: CommandRunner; commands: readonly CommandAvailability[] }>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const { view, failure, unanswered, sending } = runner;
  // The permission guard answers 403 without a refusal code.
  const refusalText = () =>
    statusOf(failure) === 403 && codeOf(failure) === null
      ? t('devices.commands.refusal.permission_denied')
      : errorText(failure, (code) => `devices.commands.refusal.${code}`);
  const sent = commands.find((command) => command.id === view?.command);
  const name = sent ? t(sent.labelKey) : (view?.command ?? '');
  const outcome = (
    <>
      {failure !== null && (
        <div data-cy="matter-command-failure">
          <StatusAlert
            status={unanswered ? 'warning' : 'danger'}
            title={unanswered ? t('devices.commands.unanswered') : refusalText()}
          />
        </div>
      )}
      {view && (
        <div data-cy="matter-command-outcome" data-result={view.result ?? view.phase}>
          <StatusAlert
            status={view.result ? STATUS[view.result] : 'default'}
            title={t(outcomeKey(view), { status: view.rejectedStatus ?? '' })}
          >
            <span className="mt:block">
              {t('devices.commands.last', {
                command: view.args.level === undefined ? name : `${name} ${view.args.level}`,
              })}
            </span>
            {view.lateReport && (
              <span className="mt:block" data-cy="matter-command-late">
                {t(`devices.commands.lateReport.${view.lateReport.matchesRequested ? 'matches' : 'differs'}`)}
              </span>
            )}
          </StatusAlert>
        </div>
      )}
    </>
  );
  // Always rendered: a screen reader announces what changes inside a live region, not a region that appears with it.
  return (
    <div role="status" className="mt:flex mt:flex-col mt:gap-2 mt:empty:-mt-2">
      {sending !== null ? (
        <p className="mt:text-sm mt:text-muted" data-cy="matter-command-sending">
          {t('devices.commands.pending.requested')}
        </p>
      ) : (
        (view || failure !== null) && outcome
      )}
    </div>
  );
}
