import { useMqttServersGetAll } from '@attraccess/react-query-client';
import { Button } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { WithMqttServers } from '../shared/WithMqttServers';
import { FoundMqttDevices } from '../start/FoundMqttDevices';
import { NewDeviceFlow } from '../start/NewDeviceFlow';
import { useStartTranslations } from '../start/useStartTranslations';

interface AddMqttDeviceProps {
  /** The device was saved or added; its ID. */
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
}

/**
 * The add page of MQTT devices: what announced itself on the MQTT servers comes first. Only when the device is not
 * among them, the way of defining it follows, and the server is asked, unless there is just one.
 */
export function AddMqttDevice({ onAdded, onCancel }: Readonly<AddMqttDeviceProps>) {
  const { t } = useStartTranslations();
  const { data: servers } = useMqttServersGetAll();
  const [isNotListed, setIsNotListed] = useState(false);
  const soleServerId = servers?.length === 1 ? String(servers[0].id) : undefined;

  return (
    <WithMqttServers>
      {(items) => {
        if (items.length === 0) return null;
        if (isNotListed) {
          return (
            <NewDeviceFlow
              kind="mqtt"
              soleServerId={soleServerId}
              onAdded={onAdded}
              onCancel={onCancel}
              onBack={() => setIsNotListed(false)}
            />
          );
        }
        return (
          <div className="flex flex-col gap-6">
            <FoundMqttDevices onAdded={onAdded} />
            <Button
              variant="secondary"
              className="self-start"
              onPress={() => setIsNotListed(true)}
              data-cy="device-not-listed"
            >
              {t('find.notListed')}
            </Button>
          </div>
        );
      }}
    </WithMqttServers>
  );
}
