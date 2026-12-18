import { MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';
import { DeviceForm, type KindFormProps } from './DeviceForm';
import { mqttDefinitionOf } from './model/mqttDefinitionOf';
import type { MqttDeviceDraft } from './model/mqttDraft';
import { MqttDeviceSections } from './sections/MqttDeviceSections';
import { useMqttDeviceApi } from './useMqttDeviceApi';

/** Creates or changes an MQTT device: its server, availability, what it reports, what happens and what it does. */
export function MqttDeviceForm(props: Readonly<KindFormProps<MqttDeviceDraft>>) {
  const api = useMqttDeviceApi();
  return (
    <DeviceForm
      {...props}
      provider={MQTT_DEVICE_PROVIDER}
      api={api}
      definitionOf={mqttDefinitionOf}
      Sections={MqttDeviceSections}
    />
  );
}
