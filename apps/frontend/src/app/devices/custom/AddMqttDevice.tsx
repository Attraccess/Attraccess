import { MQTT_DEVICE_TEMPLATES, type MqttDeviceDefinition } from '@attraccess/application-models';
import { useMqttServersGetAll } from '@attraccess/react-query-client';
import { Button } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { MqttDeviceForm } from '../form/MqttDeviceForm';
import { mqttDraftOf } from '../form/model/mqttDraftOf';
import { emptyMqttDraft } from '../form/model/mqttItems';
import { WithMqttServers } from '../shared/WithMqttServers';
import { FoundMqttDevices } from '../start/FoundMqttDevices';
import { NewDeviceFlow } from '../start/NewDeviceFlow';
import { useStartTranslations } from '../start/useStartTranslations';

interface AddMqttDeviceProps {
  /** The device was saved or added; its ID. */
  onAdded: (deviceId: string) => void;
  onCancel: () => void;
}

const fromTemplate = (definition: MqttDeviceDefinition) => mqttDraftOf({ name: '', definition, isSaved: false });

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
      {(items) =>
        items.length > 0 && (
          <>
            {/* Kept while hidden, so going back shows what was found instead of searching every server again. */}
            <div className={isNotListed ? undefined : 'flex flex-col gap-6'} hidden={isNotListed}>
              <FoundMqttDevices onAdded={onAdded} />
              <Button
                variant="secondary"
                className="self-start"
                onPress={() => setIsNotListed(true)}
                data-cy="device-not-listed"
              >
                {t('find.notListed')}
              </Button>
              <div className="flex justify-end">
                <Button variant="secondary" onPress={onCancel} data-cy="device-find-cancel">
                  {t('cancel')}
                </Button>
              </div>
            </div>
            {isNotListed && (
              <NewDeviceFlow
                templates={MQTT_DEVICE_TEMPLATES}
                draftOf={fromTemplate}
                emptyDraft={emptyMqttDraft}
                asksServer={soleServerId === undefined}
                soleServerId={soleServerId}
                Form={MqttDeviceForm}
                onAdded={onAdded}
                onCancel={onCancel}
                onBack={() => setIsNotListed(false)}
              />
            )}
          </>
        )
      }
    </WithMqttServers>
  );
}
