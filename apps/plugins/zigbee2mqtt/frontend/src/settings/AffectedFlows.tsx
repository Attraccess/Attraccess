// What disconnecting breaks: the flows that use a device of the connection.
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
          <li key={flow.id}>{flow.resourceName === null ? flow.name : `${flow.resourceName}: ${flow.name}`}</li>
        ))}
      </ul>
    </div>
  );
}
