import type { ResourceDeviceDto } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { DeviceHealthChip } from '../shared/DeviceHealthChip';
import { DeviceReadingText } from '../shared/DeviceReadingText';
import { DeviceThumbnail } from '../shared/DeviceThumbnail';
import { deviceName } from '../shared/deviceName';
import { devicePath } from '../shared/devicePaths';
import { deviceValueName } from '../shared/deviceValueName';
import { useSharedTranslations } from '../shared/useSharedTranslations';
import de from './de.json';
import { distinctFlows, nodePath } from './describeDevices';
import en from './en.json';
import { useProviderName } from '../shared/useProviderName';

interface ResourceDeviceRowProps {
  resourceId: number;
  device: ResourceDeviceDto;
}

/** One device of the resource: how it is, the values the flows use, and the flows. */
export function ResourceDeviceRow({ resourceId, device }: Readonly<ResourceDeviceRowProps>) {
  const { t, language } = useTranslations({ en, de });
  const { t: tShared } = useSharedTranslations();
  const { health, missing, values, nodes } = device;
  const providerName = useProviderName()(device);
  return (
    <li className="flex flex-col gap-1 py-3 text-sm" data-cy="resource-device">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <DeviceThumbnail picture={device.picture} />
          <div className="min-w-0 wrap-anywhere">
            <Link to={devicePath(device)} className="font-medium hover:underline">
              {deviceName(device, tShared)}
            </Link>
            <span className="block text-xs text-muted">{providerName}</span>
          </div>
        </div>
        <DeviceHealthChip health={health} missing={missing} isAtEnd />
      </div>
      {values.map((value) => (
        <div key={`${value.part}/${value.state}`} className="flex flex-wrap justify-between gap-x-4">
          <span className="text-muted wrap-anywhere">{deviceValueName(value, language)}</span>
          <DeviceReadingText kind={value} reading={value.reading} isDetailed />
        </div>
      ))}
      <p className="text-muted wrap-anywhere">
        {t('usedBy')}{' '}
        {distinctFlows(nodes).map((node, index) => (
          <span key={node.flowId}>
            {index > 0 && ', '}
            <Link to={nodePath(resourceId, node)} className="text-accent hover:underline">
              {node.flowName}
            </Link>
            {!node.flowEnabled && ` (${t('switchedOff')})`}
          </span>
        ))}
      </p>
    </li>
  );
}
