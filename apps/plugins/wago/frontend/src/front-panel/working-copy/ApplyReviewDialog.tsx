import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { digitalTerminalsFor } from '../../../../backend/configuration/digital';
import type { ConfigurationImpact } from '../../api/client';
import { useWagoTranslations } from '../../i18n';
import type { FrontPanelWorkingCopy } from './useFrontPanel';

interface ApplyReviewDialogProps {
  panel: Pick<
    FrontPanelWorkingCopy,
    'review' | 'applied' | 'configuration' | 'live' | 'diagnostics' | 'busy' | 'cancelReview' | 'confirmApply'
  >;
  /** The controller's CC100 order number, for the terminal names printed on it (751-9301 when unknown). */
  model: string | null | undefined;
}

/** Confirmation before the reviewed working copy is published: current output states and affected flows. */
export function ApplyReviewDialog({ panel, model }: ApplyReviewDialogProps) {
  const { t, tBackendMessage } = useWagoTranslations();
  const terminals = digitalTerminalsFor(model);
  /** Each flow once, whatever number of its nodes use the channel. */
  const flowsOf = ({ references }: ConfigurationImpact) => {
    const names = references.map(({ flowId, flowName, resourceId }) => {
      const flow = flowName ?? `#${flowId}`;
      return [flowId, resourceId === null ? t('panel.globalFlow', { flow }) : flow] as const;
    });
    const flows = [...new Map(names).values()].join(', ');
    return flows === '' ? t('panel.noFlowUses') : t('panel.usedByFlows', { flows });
  };
  return (
    <StatusDialog
      isOpen={Boolean(panel.review)}
      onClose={panel.cancelReview}
      status="warning"
      title={t('panel.applyTitle')}
      closeLabel={t('panel.cancel')}
      action={{
        label: t('panel.apply'),
        onPress: panel.confirmApply,
        isPending: panel.busy,
        isDisabled: panel.busy,
      }}
    >
      <p>{t('panel.applyHint')}</p>
      <ul className="wg:mt-3 wg:flex wg:flex-col wg:gap-2">
        {panel.applied?.snapshot.logicalChannels
          .filter((channel) => channel.capabilities.includes('output'))
          .map((channel) => {
            const point = panel.applied?.snapshot.physicalPoints.find((item) => item.id === channel.physicalPointId);
            const terminal =
              point?.hardwareProfile === '751-9301'
                ? terminals.find((item) => item.direction === 'output' && item.channel === point.channel)
                : undefined;
            const sample = panel.live.enabled
              ? panel.diagnostics.data?.channels
                  .find((item) => item.id === channel.id)
                  ?.samples.find((item) => item.kind === 'output' && item.current && typeof item.value === 'boolean')
              : undefined;
            return (
              <li key={channel.id}>
                {terminal && `${terminal.label} · `}
                {panel.applied?.metadata.names[channel.id] ?? channel.id}:{' '}
                <strong>{sample ? (sample.value ? t('panel.high') : t('panel.low')) : t('panel.unknown')}</strong>
              </li>
            );
          })}
      </ul>
      {!panel.applied?.snapshot.logicalChannels.some((channel) => channel.capabilities.includes('output')) && (
        <p>{t('panel.noAppliedOutputs')}</p>
      )}
      {Boolean(panel.review?.impacts.length) && (
        <>
          <p className="wg:mt-3">{t('panel.flowImpactHint', { count: panel.review?.impacts.length ?? 0 })}</p>
          <ul className="wg:mt-3 wg:flex wg:flex-col wg:gap-2">
            {panel.review?.impacts.map((impact) => (
              <li key={impact.channelId}>
                {/* A removed channel has no name left in the working copy. */}
                {panel.configuration?.metadata.names[impact.channelId] ??
                  panel.applied?.metadata.names[impact.channelId] ??
                  impact.channelId}{' '}
                · {flowsOf(impact)}
                <p>{tBackendMessage(impact.message)}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </StatusDialog>
  );
}
