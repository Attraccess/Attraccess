import type { DeviceFlowWithNodesDto, DevicePartDto } from '@attraccess/react-query-client';
import { WorkflowIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FlatSection } from '../../../components/flatSection';
import { flowEditorPath } from '../../resources/details/flows/flowOwner';
import { FlowLink } from '../shared/FlowLink';
import { useDetailsTranslations } from './useDetailsTranslations';
import { usedThingName } from './usedThingName';

interface DeviceFlowsProps {
  flows: readonly DeviceFlowWithNodesDto[];
  parts: readonly DevicePartDto[];
}

/** The flows that use the device, and the nodes in them that do. */
export function DeviceFlows({ flows, parts }: Readonly<DeviceFlowsProps>) {
  const { t, language } = useDetailsTranslations();
  return (
    <FlatSection icon={<WorkflowIcon className="size-4" />} title={t('flows')} data-cy="device-details-flows">
      {flows.length === 0 ? (
        <p className="text-sm text-muted">{t('noFlows')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {flows.map((flow) => (
            <li key={flow.id}>
              <FlowLink flow={flow} />
              <ul className="flex flex-wrap gap-x-3 text-sm">
                {flow.nodes.map((node) => (
                  <li key={node.id}>
                    <Link
                      to={`${flowEditorPath({ resourceId: flow.resourceId, flowId: flow.id })}?node=${encodeURIComponent(node.id)}`}
                      className="text-muted hover:underline wrap-anywhere"
                    >
                      {usedThingName(node, parts, language) ?? node.label ?? t('node')}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </FlatSection>
  );
}
