import type { ReplacementReportDto } from '@attraccess/react-query-client';
import { Button, DeviceReplacementReport } from '@attraccess/plugins-frontend-ui';
import { Checkbox, Description } from '@heroui/react';
import { useReplaceTranslations } from './useReplaceTranslations';

interface ReplacePreviewProps {
  report: ReplacementReportDto;
  /** The flows switch something with the device. */
  hasActions: boolean;
  dropsIgnoredLoss: boolean;
  onDropsIgnoredLossChange: (drops: boolean) => void;
  isApplying: boolean;
  /** The report is still the one of the choice before. */
  isOutdated: boolean;
  isChecking: boolean;
  /** Flows were changed already: there is nothing to cancel any more. */
  isDone: boolean;
  onApply: () => void;
  onCancel: () => void;
  /** Looks at the flows again, after something changed elsewhere. */
  onCheckAgain: () => void;
}

/** Reasons that end elsewhere, by waiting or in the flow's own page: the preview is then asked for again. */
const ENDS_ELSEWHERE = [
  'being_edited',
  'session_running',
  'changed',
  'connection_loss',
  'health_differs',
  'value_expires',
  'unit_differs',
  'message_data',
  'result_read',
];

/** Reasons that another choice above can end. */
const OTHER_MATCH = ['not_matched', 'message_differs', 'event_differs', 'filter_missing'];

/** What replacing does to each flow as things are matched now, and the button that does it. */
export function ReplacePreview(props: Readonly<ReplacePreviewProps>) {
  const {
    report,
    hasActions,
    dropsIgnoredLoss,
    onDropsIgnoredLossChange,
    isApplying,
    isOutdated,
    isChecking,
    isDone,
    onApply,
    onCancel,
    onCheckAgain,
  } = props;
  const { t } = useReplaceTranslations();
  const has = (code: string) => report.flows.some(({ conflicts }) => conflicts.some((entry) => entry.code === code));
  const count = report.flows.filter(({ status }) => status === 'convertible').length + report.hidden.converted;
  return (
    <section className="flex flex-col items-start gap-3">
      <DeviceReplacementReport flows={report.flows} hidden={report.hidden} />
      {hasActions && count > 0 && <p className="text-sm text-muted">{t('preview.confirmHint')}</p>}
      {OTHER_MATCH.some(has) && <p className="text-sm text-muted">{t('preview.matchHint')}</p>}
      {has('unit_differs') && <p className="text-sm text-muted">{t('preview.unitHint')}</p>}
      {(dropsIgnoredLoss || has('connection_loss')) && (
        <Checkbox isSelected={dropsIgnoredLoss} onChange={onDropsIgnoredLossChange} data-cy="replace-drop-loss">
          <Checkbox.Content>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            {t('preview.dropLoss')}
          </Checkbox.Content>
          <Description>{t('preview.dropLossHint')}</Description>
        </Checkbox>
      )}
      <div className="flex flex-wrap gap-2">
        {(count > 0 || !isDone) && (
          <Button variant="primary" isDisabled={count === 0 || isOutdated} isPending={isApplying} onPress={onApply}>
            {t('preview.apply', { count })}
          </Button>
        )}
        {ENDS_ELSEWHERE.some(has) && (
          <Button variant="secondary" isPending={isChecking && !isApplying} onPress={onCheckAgain}>
            {t('preview.checkAgain')}
          </Button>
        )}
        <Button variant="secondary" onPress={onCancel}>
          {t(isDone ? 'preview.done' : 'preview.cancel')}
        </Button>
      </div>
    </section>
  );
}
