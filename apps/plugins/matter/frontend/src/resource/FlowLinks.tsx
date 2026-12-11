import { Link } from '@heroui/react';
import type { MatterResourceFlowUse } from '../../../shared/resource-devices';
import { useMatterTranslations } from '../i18n';
import { distinctFlows, flowLabel } from './describeResourceSection';

/** The flows that use a device, each once, as a link to its node in the flow editor. */
export function FlowLinks({ flows }: Readonly<{ flows: MatterResourceFlowUse[] }>) {
  const { t } = useMatterTranslations();
  return (
    <span className="mt:text-muted">
      {t('resource.usedBy')}:{' '}
      {distinctFlows(flows).map((flow, index) => (
        <span key={flow.flowNodeId}>
          {index > 0 && ', '}
          <Link href={flow.href}>{flowLabel(flow, { t })}</Link>
        </span>
      ))}
    </span>
  );
}
