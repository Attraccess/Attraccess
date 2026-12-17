// "Shelly on the network": add a device whose IP address is known, or let Attraccess search the network for Shellys.
import { Button } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useShellyTranslations } from '../i18n';
import { AddByIpForm } from './AddByIpForm';
import { DiscoverPanel } from './DiscoverPanel';

export function AddNetworkDevice({ onAdded, onCancel }: { onAdded: (deviceId: string) => void; onCancel: () => void }) {
  const { t } = useShellyTranslations();
  const [mode, setMode] = useState<'address' | 'discover'>('address');
  return (
    <div className="sh:flex sh:flex-col sh:gap-4">
      <div className="sh:flex sh:flex-wrap sh:gap-2" role="group" aria-label={t('add.mode')}>
        <Button
          variant={mode === 'address' ? 'primary' : 'secondary'}
          onPress={() => setMode('address')}
          data-cy="shelly-add-mode-address"
        >
          {t('add.byAddress')}
        </Button>
        <Button
          variant={mode === 'discover' ? 'primary' : 'secondary'}
          onPress={() => setMode('discover')}
          data-cy="shelly-add-mode-discover"
        >
          {t('add.discover')}
        </Button>
      </div>
      {mode === 'address' ? (
        <AddByIpForm onAdded={onAdded} onCancel={onCancel} />
      ) : (
        <DiscoverPanel onOpen={onAdded} onCancel={onCancel} />
      )}
    </div>
  );
}
