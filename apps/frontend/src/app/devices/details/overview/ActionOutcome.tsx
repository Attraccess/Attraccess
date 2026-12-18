import type { DeviceActionRunDto } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';
import { deviceReasonText } from '../../shared/deviceReasonText';
import { useOverviewTranslations } from './useOverviewTranslations';

const COLORS = {
  confirmed: 'success',
  sent: 'accent',
  rejected: 'danger',
  unconfirmed: 'warning',
  refused: 'warning',
  unreachable: 'danger',
} as const;

interface ActionOutcomeProps {
  actionName: string;
  result: DeviceActionRunDto;
}

/** What happened when an action was tried: the outcome in a sentence, and why when it did not work. */
export function ActionOutcome({ actionName, result }: Readonly<ActionOutcomeProps>) {
  const { t, language } = useOverviewTranslations();
  const reason = result.outcome === 'confirmed' ? null : deviceReasonText(result.reason, language);
  const seconds = (result.durationMs / 1_000).toFixed(1);
  return (
    <div className="flex flex-col gap-1 text-sm" role="status" data-cy={`device-action-outcome-${result.outcome}`}>
      <span className="flex flex-wrap items-center gap-2">
        <Chip size="sm" variant="soft" color={COLORS[result.outcome]}>
          {t(`actions.outcomeLabel.${result.outcome}`)}
        </Chip>
        <span className="wrap-anywhere">{t(`actions.outcome.${result.outcome}`, { action: actionName, seconds })}</span>
      </span>
      {reason && <span className="text-muted wrap-anywhere">{reason}</span>}
    </div>
  );
}
