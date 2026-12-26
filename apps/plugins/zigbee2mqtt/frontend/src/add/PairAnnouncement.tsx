// What a screen reader hears while pairing runs. Without the countdown, which would be read every second.
import type { PairingDevice } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { modelNameOf } from './modelNameOf';

interface Props {
  isOpen: boolean;
  /** Why the network is not open, when it is not. */
  closedText: string;
  devices: readonly PairingDevice[];
}

export function PairAnnouncement({ isOpen, closedText, devices }: Props) {
  const { t } = useZigbeeTranslations();
  const of = (device: PairingDevice) => {
    if (device.status === 'ready') return t('pair.found', { model: modelNameOf(device) ?? t('pair.unknownModel') });
    if (device.status === 'failed') return t('pair.failed');
    return `${t('pair.joined')}. ${t('pair.interviewing')}`;
  };
  const parts = [...(isOpen ? [] : [closedText]), ...devices.map(of)];
  return (
    <p role="status" className="zz:sr-only" data-cy="zigbee-pairing-status">
      {parts.length ? parts.join(' ') : t('pair.waiting')}
    </p>
  );
}
