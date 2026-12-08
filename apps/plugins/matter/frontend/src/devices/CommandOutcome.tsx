import { StatusAlert } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import { codeOf, statusOf } from '../matterApi';
import { useMatterErrorText } from '../useMatterErrorText';
import type { CommandOutcomeView, CommandResultCode, ProfileDefinition } from '../../../shared/profiles';
import { useCommandArgumentsText } from './useCommandArgumentsText';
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

/** The text key of a command's phase or result; a profile may name a result its own way (a rejected lock is blocked). */
function outcomeKey(view: CommandOutcomeView, profile: ProfileDefinition): string {
  if (view.result === null) return `devices.commands.pending.${view.phase}`;
  const own = view.result === 'rejected' ? profile.outcomeLabels?.[view.result] : undefined;
  if (own) return own;
  if (view.result === 'uncertain') return `devices.commands.result.uncertain.${view.reason ?? 'timeout'}`;
  if (view.result === 'rejected' && !view.rejectedStatus) return 'devices.commands.result.rejectedWithoutStatus';
  return `devices.commands.result.${view.result}`;
}

/**
 * The outcome of the last command of a capability, in plain words, with the values it was sent with as entered; above
 * it a refusal or a missing answer.
 */
export function CommandOutcome({ runner, profile }: Readonly<{ runner: CommandRunner; profile: ProfileDefinition }>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const argumentsText = useCommandArgumentsText();
  const { view, failure, unanswered, sending } = runner;
  // The permission guard answers 403 without a refusal code.
  const refusalText = () =>
    statusOf(failure) === 403 && codeOf(failure) === null
      ? t('devices.commands.refusal.permission_denied')
      : errorText(failure, (code) => `devices.commands.refusal.${code}`);
  const sent = profile.commands.find((command) => command.id === view?.command);
  const name = sent ? t(sent.labelKey) : (view?.command ?? '');
  const title = (shown: CommandOutcomeView) => {
    const text = t(outcomeKey(shown, profile), { status: shown.rejectedStatus ?? '' });
    // A profile's own rejection text does not name the device's status; it follows in brackets.
    const own = shown.result === 'rejected' && profile.outcomeLabels?.rejected !== undefined;
    return own && shown.rejectedStatus ? `${text} (${shown.rejectedStatus})` : text;
  };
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
          <StatusAlert status={view.result ? STATUS[view.result] : 'default'} title={title(view)}>
            <span className="mt:block">
              {t('devices.commands.last', {
                command: [name, ...argumentsText(sent, view.args)].join(', '),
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
