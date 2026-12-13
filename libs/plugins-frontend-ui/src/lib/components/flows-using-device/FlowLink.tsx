import type { DeviceFlowDto } from '@attraccess/react-query-client';
import { Link } from 'react-router-dom';
import { useTranslations } from '../../i18n';
import de from './de.json';
import en from './en.json';
import { flowEditorPath } from './flowEditorPath';

interface FlowLinkProps {
  flow: Pick<DeviceFlowDto, 'id' | 'name' | 'enabled' | 'stopped' | 'resourceId' | 'resourceName'>;
  /** For places where something is being edited, which a change of page would lose. */
  opensNewTab?: boolean;
}

/** A flow by its name, with its resource if it belongs to one, as a link into the editor. */
export function FlowLink({ flow, opensNewTab }: Readonly<FlowLinkProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <span className="wrap-anywhere">
      <Link
        to={flowEditorPath({ resourceId: flow.resourceId, flowId: flow.id })}
        className="text-accent hover:underline"
        {...(opensNewTab && { target: '_blank', rel: 'noreferrer' })}
      >
        {flow.resourceName === null ? flow.name : t('inResource', { flow: flow.name, resource: flow.resourceName })}
      </Link>
      {flow.stopped && <span className="text-danger"> · {t('stopped')}</span>}
      {!flow.enabled && <span className="text-muted"> · {t('switchedOff')}</span>}
    </span>
  );
}
