import type { ReplacementReportDto } from '@attraccess/react-query-client';
import { Button, DeviceReplacementReport } from '@attraccess/plugins-frontend-ui';
import { Checkbox, Description } from '@heroui/react';
import { useReplaceTranslations } from './useReplaceTranslations';

interface ReplacePreviewProps {
  report: ReplacementReportDto;
  dropsIgnoredLoss: boolean;
  onDropsIgnoredLossChange: (drops: boolean) => void;
  isApplying: boolean;
  /** The report is still the one of the choice before. */
  isOutdated: boolean;
  onApply: () => void;
  onCancel: () => void;
  /** Looks at the flows again, after something changed elsewhere. */
  onCheckAgain: () => void;
}

/** Reasons that end elsewhere, by waiting or in the flow's own page: the preview is then asked for again. */
const ENDS_ELSEWHERE = ['being_edited', 'session_running', 'changed', 'connection_loss'];

/** What replacing does to each flow as things are matched now, and the button that does it. */
export function ReplacePreview(props: Readonly<ReplacePreviewProps>) {
  const {
    report,
    dropsIgnoredLoss,
    onDropsIgnoredLossChange,
    isApplying,
    isOutdated,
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
      {(has('state_differs') || has('argument_differs')) && (
        <p className="text-sm text-muted">{t('preview.unitHint')}</p>
      )}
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
        <Button variant="primary" isDisabled={count === 0 || isOutdated} isPending={isApplying} onPress={onApply}>
          {t('preview.apply', { count })}
        </Button>
        {ENDS_ELSEWHERE.some(has) && (
          <Button variant="secondary" onPress={onCheckAgain}>
            {t('preview.checkAgain')}
          </Button>
        )}
        <Button variant="secondary" onPress={onCancel}>
          {t('preview.cancel')}
        </Button>
      </div>
    </section>
  );
}
