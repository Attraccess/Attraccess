import { StatusDialog } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { digitalTerminalsFor } from '../../../../backend/configuration/digital';
import type { ConfigurationImpact } from '../../api/client';
import { useWagoTranslations } from '../../i18n';
import type { FrontPanelWorkingCopy } from './useFrontPanel';

interface FlowImpactDialogProps {
  panel: Pick<FrontPanelWorkingCopy, 'impacts' | 'applied' | 'configuration' | 'busy' | 'cancelApply' | 'applyAnyway'>;
  /** The controller's CC100 order number, for the terminal names printed on it (751-9301 when unknown). */
  model: string | null | undefined;
}

/** Asks before an apply that would break flows: which parts, and which flows use them. */
export function FlowImpactDialog({ panel, model }: FlowImpactDialogProps) {
  const { t } = useWagoTranslations();
  // Kept while the dialog closes, so that its text does not change on the way out.
  const [impacts, setImpacts] = useState(panel.impacts ?? []);
  if (panel.impacts && panel.impacts !== impacts) setImpacts(panel.impacts);
  const flowKey = ({ resourceId, flowId }: ConfigurationImpact['flows'][number]) => `${resourceId}:${flowId}`;
  const count = new Set(impacts.flatMap((impact) => impact.flows.map(flowKey))).size;
  /** A removed part has no name left in the working copy, and an unnamed terminal none at all. */
  const partName = (id: string) => {
    const name = panel.configuration?.metadata.names[id] ?? panel.applied?.metadata.names[id];
    if (name) return name;
    const channel = panel.applied?.snapshot.logicalChannels.find((item) => item.id === id);
    const point = panel.applied?.snapshot.physicalPoints.find((item) => item.id === channel?.physicalPointId);
    const terminal =
      point?.hardwareProfile === '751-9301'
        ? digitalTerminalsFor(model).find((item) => item.channel === point.channel)
        : undefined;
    return terminal?.label ?? id;
  };
  return (
    <StatusDialog
      isOpen={Boolean(panel.impacts)}
      onClose={panel.cancelApply}
      status="warning"
      title={t('panel.flowsAffected', { count })}
      closeLabel={t('panel.cancel')}
      action={{
        label: t('panel.applyAnyway'),
        onPress: panel.applyAnyway,
        isPending: panel.busy,
        isDisabled: panel.busy,
      }}
    >
      <ul className="wg:flex wg:flex-col wg:gap-2">
        {impacts.map((impact) => (
          <li key={impact.channelId}>
            {t(`panel.impact.${impact.change}`, {
              name: partName(impact.channelId),
              flows: impact.flows
                .map((flow) => t('panel.quoted', { name: flow.flowName ?? `#${flow.flowId}` }))
                .join(', '),
            })}
          </li>
        ))}
      </ul>
    </StatusDialog>
  );
}
