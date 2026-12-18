import {
  HTTP_DEVICE_TEMPLATES,
  MQTT_DEVICE_TEMPLATES,
  type CustomDeviceProviderKey,
  type HttpDeviceTemplate,
  type MqttDeviceTemplate,
} from '@attraccess/application-models';

export type DeviceTemplate = HttpDeviceTemplate | MqttDeviceTemplate;

/** The templates of the HTTP devices or of the MQTT devices. */
export const deviceTemplatesOf = (kind: CustomDeviceProviderKey): readonly DeviceTemplate[] =>
  kind === 'mqtt' ? MQTT_DEVICE_TEMPLATES : HTTP_DEVICE_TEMPLATES;
