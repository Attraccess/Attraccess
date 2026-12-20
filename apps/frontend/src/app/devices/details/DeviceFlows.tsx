import {
  ResourceFlowNodeType,
  type DeviceFlowNodeDto,
  type DeviceFlowWithNodesDto,
  type DevicePartDto,
} from '@attraccess/react-query-client';
import { FlowLink, flowEditorPath } from '@attraccess/plugins-frontend-ui';
import { WorkflowIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FlatSection } from '../../../components/flatSection';
import { useDetailsTranslations } from './useDetailsTranslations';
import { usedThingName } from './usedThingName';

interface DeviceFlowsProps {
  flows: readonly DeviceFlowWithNodesDto[];
  parts: readonly DevicePartDto[];
}

/** Several nodes of a flow can use the same thing: the first one stands for all of them. */
function namedOnce(nodes: readonly DeviceFlowNodeDto[], nameOf: (node: DeviceFlowNodeDto) => string) {
  const named = new Map<string, DeviceFlowNodeDto>();
  for (const node of nodes) if (!named.has(nameOf(node))) named.set(nameOf(node), node);
  return [...named].map(([name, node]) => ({ name, node }));
}

/** The flows that use the device, and the nodes in them that do. */
export function DeviceFlows({ flows, parts }: Readonly<DeviceFlowsProps>) {
  const { t, language } = useDetailsTranslations();
  const nameOf = (node: DeviceFlowNodeDto) =>
    node.type === ResourceFlowNodeType.INPUT_DEVICE_HEALTH_CHANGED
      ? t('health')
      : (usedThingName(node, parts, language) ?? node.label ?? t('node'));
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
                <li className="text-muted">{t('uses')}</li>
                {namedOnce(flow.nodes, nameOf).map(({ node, name }) => (
                  <li key={node.id}>
                    <Link
                      to={`${flowEditorPath({ resourceId: flow.resourceId, flowId: flow.id })}?node=${encodeURIComponent(node.id)}`}
                      className="text-accent hover:underline wrap-anywhere"
                    >
                      {name}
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
