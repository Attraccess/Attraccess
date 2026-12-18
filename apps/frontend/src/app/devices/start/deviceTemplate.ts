import type {
  CustomDeviceTemplateInput,
  CustomDeviceTemplateLanguage,
  CustomDeviceTemplateText,
  CustomDeviceTemplateValues,
} from '@attraccess/application-models';

/** What the templates of HTTP devices and of MQTT devices have in common; `build` makes the definition of the kind. */
export interface DeviceTemplate<Definition> {
  id: string;
  name: CustomDeviceTemplateText;
  inputs: readonly CustomDeviceTemplateInput[];
  build(values: CustomDeviceTemplateValues, language: CustomDeviceTemplateLanguage): Definition;
}
