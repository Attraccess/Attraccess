import { Link } from '@heroui/react';
import type { ShellyResourceFlowUse } from '../../../resource-devices-types';
import { useShellyTranslations } from '../i18n';
import { distinctFlows, flowLabel } from './describeResourceSection';

/** The flows that use a device, each once, as a link to its node in the flow editor. */
export function FlowLinks({ flows }: Readonly<{ flows: ShellyResourceFlowUse[] }>) {
  const { t } = useShellyTranslations();
  return (
    <span className="sh:text-muted">
      {t('resource.usedBy')}:{' '}
      {distinctFlows(flows).map((flow, index) => (
        <span key={flow.nodeId}>
          {index > 0 && ', '}
          <Link href={flow.href}>{flowLabel(flow, { t })}</Link>
        </span>
      ))}
    </span>
  );
}
