// The one way to add a Shelly: the Shellys found on the network come first, then two other ways (by address, new over
// Bluetooth) that open inline with a Back to the start.
import { Button } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { ArrowLeftIcon, BluetoothIcon, KeyboardIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BluetoothSetupPanel } from '../devices/bluetooth/BluetoothSetupPanel';
import { useShellyTranslations } from '../i18n';
import { SHELLY_DEVICES_PATH } from '../shellyPaths';
import { AddByIpForm } from './AddByIpForm';
import { DiscoverPanel } from './DiscoverPanel';

type Step = 'start' | 'address' | 'bluetooth';

export function AddShellyDevice({ onAdded, onCancel }: { onAdded: (deviceId: string) => void; onCancel: () => void }) {
  const { t } = useShellyTranslations();
  const [step, setStep] = useState<Step>('start');
  const navigate = useNavigate();
  // "Done" after a search or an add that has no page to open yet: the Shellys in the device list, not the kind picker.
  const done = () => navigate(SHELLY_DEVICES_PATH);

  if (step !== 'start') {
    return (
      <div className="sh:flex sh:flex-col sh:gap-4">
        <div>
          <Button variant="ghost" size="sm" onPress={() => setStep('start')} data-cy="shelly-add-back">
            <ArrowLeftIcon className="sh:h-4 sh:w-4" /> {t('add.back')}
          </Button>
        </div>
        {step === 'address' ? (
          <AddByIpForm onAdded={onAdded} onCancel={onCancel} onDone={done} />
        ) : (
          <BluetoothSetupPanel onAdded={onAdded} onCancel={onCancel} onDone={done} />
        )}
      </div>
    );
  }

  return (
    <div className="sh:flex sh:flex-col sh:gap-6">
      <section className="sh:flex sh:flex-col sh:gap-3" aria-label={t('add.found')}>
        <h2 className="sh:text-lg sh:font-semibold">{t('add.found')}</h2>
        <DiscoverPanel onOpen={onAdded} onCancel={onCancel} onDone={done} autoStart />
      </section>
      <section className="sh:flex sh:flex-col sh:gap-3" aria-label={t('add.otherWays')}>
        <h2 className="sh:text-lg sh:font-semibold">{t('add.otherWays')}</h2>
        <Card>
          <Card.Header>
            <Card.Title>{t('add.wayAddress')}</Card.Title>
            <Card.Description>{t('add.wayAddressHint')}</Card.Description>
          </Card.Header>
          <Card.Footer>
            <Button variant="secondary" onPress={() => setStep('address')} data-cy="shelly-add-way-address">
              <KeyboardIcon className="sh:h-4 sh:w-4" /> {t('add.wayAddress')}
            </Button>
          </Card.Footer>
        </Card>
        <Card>
          <Card.Header>
            <Card.Title>{t('add.wayBluetooth')}</Card.Title>
            <Card.Description>{t('add.wayBluetoothHint')}</Card.Description>
          </Card.Header>
          <Card.Footer>
            <Button variant="secondary" onPress={() => setStep('bluetooth')} data-cy="shelly-add-way-bluetooth">
              <BluetoothIcon className="sh:h-4 sh:w-4" /> {t('add.wayBluetooth')}
            </Button>
          </Card.Footer>
        </Card>
      </section>
    </div>
  );
}
