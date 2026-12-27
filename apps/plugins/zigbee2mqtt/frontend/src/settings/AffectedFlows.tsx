// What disconnecting or moving a connection breaks: the flows that use a device of the connection.
import { FlowLink } from '@attraccess/plugins-frontend-ui';
import { useQuery } from '@tanstack/react-query';
import { listHostDevices } from '../api';
import { useZigbeeTranslations } from '../i18n';

export function AffectedFlows({ deviceIds }: { deviceIds: string[] }) {
  const { t } = useZigbeeTranslations();
  const devices = useQuery({ queryKey: ['zigbee2mqtt', 'affected'], queryFn: listHostDevices, gcTime: 0 });
  if (devices.isPending) return <p>{t('connections.affectedLoading')}</p>;
  if (devices.error) return <p>{t('connections.affectedError')}</p>;
  const flows = new Map(
    devices.data
      .filter((device) => device.provider === 'zigbee2mqtt' && deviceIds.includes(device.id))
      .flatMap((device) => device.flows.map((flow) => [flow.id, flow] as const)),
  );
  if (flows.size === 0) return <p>{t('connections.affectedNone')}</p>;
  return (
    <div className="zz:flex zz:flex-col zz:gap-1">
      <p>{t('connections.affected')}</p>
      <ul className="zz:list-disc zz:pl-5 zz:wrap-anywhere">
        {[...flows.values()].map((flow) => (
          <li key={flow.id}>
            {/* A new tab: leaving the page would close the dialog. */}
            <FlowLink flow={flow} opensNewTab />
          </li>
        ))}
      </ul>
    </div>
  );
}
