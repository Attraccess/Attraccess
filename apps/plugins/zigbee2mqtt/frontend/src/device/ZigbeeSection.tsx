// Settings → Zigbee of a device: what it is on the network, setting it up again and forcing its removal.
import {
  Button,
  ConfirmableButton,
  DateTimeDisplay,
  ErrorAlert,
  FlowsUsingDevice,
  StatusAlert,
  StatusDialog,
  TableDataLoadingIndicator,
} from '@attraccess/plugins-frontend-ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { forceRemoveDevice, getDevice, setUpDevice } from '../api';
import { useZigbeeTranslations } from '../i18n';

// Zigbee2MQTT's names of the power sources; another one is shown as it comes.
const POWER_SOURCES: Record<string, string> = {
  Unknown: 'unknown',
  'Mains (single phase)': 'mains',
  'Mains (3 phase)': 'threePhase',
  Battery: 'battery',
  'DC Source': 'dc',
  'Emergency mains constantly powered': 'emergency',
  'Emergency mains and transfer switch': 'emergencySwitch',
};

export function ZigbeeSection({ deviceId }: { deviceId: string }) {
  const { t } = useZigbeeTranslations();
  const navigate = useNavigate();
  const [removed, setRemoved] = useState(false);
  const info = useQuery({
    queryKey: ['zigbee2mqtt', 'device', deviceId],
    queryFn: () => getDevice(deviceId),
    refetchInterval: 10_000,
    enabled: !removed,
  });
  const setUp = useMutation({ mutationFn: () => setUpDevice(deviceId), onSuccess: () => info.refetch() });
  const force = useMutation({
    mutationFn: () => forceRemoveDevice(deviceId),
    onSuccess: () => setRemoved(true),
  });

  const device = info.data;
  if (!device) return info.error ? <ErrorAlert error={info.error} /> : <TableDataLoadingIndicator />;
  const power = device.powerSource && POWER_SOURCES[device.powerSource];
  const rows: [string, React.ReactNode][] = [
    [t('device.model'), [device.manufacturer, device.model].filter(Boolean).join(' ') || '–'],
    [t('device.address'), device.address],
    [t('device.power'), power ? t(`device.powerSources.${power}`) : (device.powerSource ?? '–')],
    [t('device.lastHeard'), device.lastHeard ? <DateTimeDisplay date={device.lastHeard} /> : t('device.never')],
    ...(device.linkQuality === null ? [] : [[t('device.signal'), `${device.linkQuality} / 255`] as [string, string]]),
  ];
  return (
    <div className="zz:flex zz:flex-col zz:gap-4">
      <dl className="zz:grid zz:grid-cols-[auto_1fr] zz:gap-x-4 zz:gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="zz:contents">
            <dt className="zz:text-muted">{label}</dt>
            <dd className="zz:wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="zz:text-sm zz:text-muted">{t('device.setUpHint')}</p>
      {setUp.isSuccess && <StatusAlert status="success">{t('device.setUpDone')}</StatusAlert>}
      <ErrorAlert error={setUp.error ?? force.error ?? info.error} />
      <div className="zz:flex zz:flex-wrap zz:gap-2">
        <Button variant="secondary" isPending={setUp.isPending} onPress={() => setUp.mutate()} data-cy="zigbee-set-up">
          {t('device.setUp')}
        </Button>
        <ConfirmableButton
          label={t('device.forceRemove')}
          status="error"
          confirm={{
            title: t('device.forceTitle'),
            message: (
              <div className="zz:flex zz:flex-col zz:gap-3">
                <p>{t('device.forceText')}</p>
                <FlowsUsingDevice provider="zigbee2mqtt" deviceId={deviceId} />
              </div>
            ),
          }}
          onConfirm={() => force.mutateAsync()}
          data-cy="zigbee-force-remove"
        />
      </div>
      <p className="zz:text-sm zz:text-muted">{t('device.forceHint')}</p>
      <StatusDialog
        isOpen={removed}
        onClose={() => navigate('/devices')}
        status="success"
        title={t('device.removed')}
        data-cy="zigbee-removed"
      >
        {t('device.removedText')}
      </StatusDialog>
    </div>
  );
}
