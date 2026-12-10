import { Button } from '@attraccess/plugins-frontend-ui';
import { BluetoothIcon, NetworkIcon } from 'lucide-react';
import { useId } from 'react';
import { useMatterTranslations } from '../../i18n';
import { StepHeading } from '../StepHeading';

/**
 * After the code: how Attraccess reaches the device. On the network (it is already on Ethernet or Wi-Fi) or over
 * Bluetooth (factory-new Wi-Fi devices), carried by this browser or an Attractap reader.
 */
export function TransportStep({
  starting,
  onNetwork,
  onBluetooth,
  onBack,
}: Readonly<{ starting: boolean; onNetwork: () => void; onBluetooth: () => void; onBack: () => void }>) {
  const { t } = useMatterTranslations();
  const networkHint = useId();
  const bluetoothHint = useId();
  return (
    <div className="mt:flex mt:flex-col mt:gap-4" data-cy="matter-transport-step">
      <StepHeading>{t('commissioning.transport.title')}</StepHeading>
      <div className="mt:grid mt:gap-3 mt:sm:grid-cols-2">
        <div className="mt:flex mt:flex-col mt:gap-2">
          <Button
            variant="primary"
            isPending={starting}
            onPress={onNetwork}
            aria-describedby={networkHint}
            data-cy="matter-transport-network"
          >
            <NetworkIcon className="mt:h-4 mt:w-4" aria-hidden />
            {t('commissioning.transport.network')}
          </Button>
          <p id={networkHint} className="mt:text-sm mt:text-muted">
            {t('commissioning.transport.networkHint')}
          </p>
        </div>
        <div className="mt:flex mt:flex-col mt:gap-2">
          <Button
            variant="secondary"
            isDisabled={starting}
            onPress={onBluetooth}
            aria-describedby={bluetoothHint}
            data-cy="matter-transport-bluetooth"
          >
            <BluetoothIcon className="mt:h-4 mt:w-4" aria-hidden />
            {t('commissioning.transport.bluetooth')}
          </Button>
          <p id={bluetoothHint} className="mt:text-sm mt:text-muted">
            {t('commissioning.transport.bluetoothHint')}
          </p>
        </div>
      </div>
      <div>
        <Button variant="tertiary" onPress={onBack} data-cy="matter-transport-back">
          {t('commissioning.transport.back')}
        </Button>
      </div>
    </div>
  );
}
