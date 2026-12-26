import { Chip } from '@heroui/react';
import type { Bridge } from '../api';
import { useZigbeeTranslations } from '../i18n';

export function BridgeStatusChip({ bridge }: { bridge: Bridge }) {
  const { t } = useZigbeeTranslations();
  const color = bridge.status === 'online' ? 'success' : bridge.status === 'connecting' ? 'default' : 'danger';
  const details =
    bridge.status === 'online'
      ? [
          `Zigbee2MQTT ${bridge.version ?? ''}`.trim(),
          `${t('status.devices', { count: bridge.deviceCount ?? 0 })}, ${t('status.groups', { count: bridge.groupCount ?? 0 })}`,
          t(bridge.pairingOpen ? 'status.pairingOpen' : 'status.pairingClosed'),
          bridge.coordinator && t('status.adapter', { type: bridge.coordinator }),
        ]
      : [];
  return (
    <div className="zz:flex zz:min-w-36 zz:flex-col zz:items-start zz:gap-1" data-cy={`zigbee-status-${bridge.id}`}>
      <Chip color={color} size="sm">
        {t(`status.${bridge.status}`)}
      </Chip>
      {details.length > 0 && <span className="zz:text-xs zz:text-muted">{details.filter(Boolean).join(' · ')}</span>}
    </div>
  );
}
