import type { DeviceFlowDto } from '@attraccess/react-query-client';
import { Link } from 'react-router-dom';
import { flowEditorPath } from '../../resources/details/flows/flowOwner';
import { useSharedTranslations } from './useSharedTranslations';

interface FlowLinkProps {
  flow: Pick<DeviceFlowDto, 'id' | 'name' | 'enabled' | 'stopped' | 'resourceId' | 'resourceName'>;
  /** Opens the flow with this node selected. */
  nodeId?: string;
  /** For places where something is being edited, which a change of page would lose. */
  opensNewTab?: boolean;
}

/** A flow by its name, with its resource if it belongs to one, as a link into the editor. */
export function FlowLink({ flow, nodeId, opensNewTab }: Readonly<FlowLinkProps>) {
  const { t } = useSharedTranslations();
  const path = flowEditorPath({ resourceId: flow.resourceId, flowId: flow.id });
  return (
    <span className="wrap-anywhere">
      <Link
        to={nodeId === undefined ? path : `${path}?node=${encodeURIComponent(nodeId)}`}
        className="text-accent hover:underline"
        {...(opensNewTab && { target: '_blank', rel: 'noreferrer' })}
      >
        {flow.resourceName === null
          ? flow.name
          : t('flows.inResource', { flow: flow.name, resource: flow.resourceName })}
      </Link>
      {flow.stopped && <span className="text-danger"> · {t('flows.stopped')}</span>}
      {!flow.enabled && <span className="text-muted"> · {t('flows.switchedOff')}</span>}
    </span>
  );
}
