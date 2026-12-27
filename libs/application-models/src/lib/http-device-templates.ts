import { HttpDeviceDefinitionSchema, type HttpDeviceDefinition, type HttpDeviceDefinitionInput } from './http-device';
import {
  templateReader,
  TEMPLATE_NAMES as NAMES,
  trimmedTemplateValue,
  type CustomDeviceTemplateInput,
  type CustomDeviceTemplateLanguage,
  type CustomDeviceTemplateReader,
  type CustomDeviceTemplateText as Text,
  type CustomDeviceTemplateValues,
} from './device-template-types';

// Starting points for HTTP devices: a template fills the form once and leaves no link behind.

export interface HttpDeviceTemplate {
  id: string;
  name: Text;
  inputs: readonly CustomDeviceTemplateInput[];
  /** What the states and actions are called depends on the administrator's language. */
  build(values: CustomDeviceTemplateValues, language: CustomDeviceTemplateLanguage): HttpDeviceDefinition;
}

type State = NonNullable<HttpDeviceDefinitionInput['states']>[number];
type Fill = (
  value: CustomDeviceTemplateReader,
  t: (text: Text) => string,
) => Omit<HttpDeviceDefinitionInput, 'connections'>;

const CONNECTION = 'http';

function template(
  id: string,
  name: Text,
  inputs: readonly CustomDeviceTemplateInput[],
  address: (values: CustomDeviceTemplateValues) => string,
  fill: Fill,
): HttpDeviceTemplate {
  return {
    id,
    name,
    inputs,
    build: (values, language) =>
      HttpDeviceDefinitionSchema.parse({
        ...fill(templateReader(values, inputs), (text) => text[language]),
        connections: [{ id: CONNECTION, baseUrl: address(values) }],
      }),
  };
}

const switchHttp = template(
  'switch-http',
  { en: 'Switch (HTTP)', de: 'Schalter (HTTP)' },
  [
    {
      key: 'address',
      name: { en: 'Address', de: 'Adresse' },
      description: { en: 'For example http://192.168.1.20', de: 'Zum Beispiel http://192.168.1.20' },
      type: 'text',
      required: true,
    },
    {
      key: 'method',
      name: { en: 'Method', de: 'Methode' },
      type: 'choice',
      required: true,
      default: 'GET',
      options: ['GET', 'POST', 'PUT'].map((value) => ({ value, name: { en: value, de: value } })),
    },
    { key: 'onPath', name: { en: 'Path that switches on', de: 'Pfad zum Einschalten' }, type: 'text', required: true },
    {
      key: 'offPath',
      name: { en: 'Path that switches off', de: 'Pfad zum Ausschalten' },
      type: 'text',
      required: true,
    },
    {
      key: 'statePath',
      name: { en: 'Path that answers the state', de: 'Pfad, der den Zustand liefert' },
      description: {
        en: 'Leave empty if the device does not tell.',
        de: 'Leer lassen, wenn das Gerät ihn nicht nennt.',
      },
      type: 'text',
      required: false,
    },
    {
      key: 'valuePath',
      name: { en: 'Place of the state in the answer', de: 'Stelle des Zustands in der Antwort' },
      description: {
        en: 'For example relay.on. Empty: the whole answer.',
        de: 'Zum Beispiel relay.on. Leer: die ganze Antwort.',
      },
      type: 'text',
      required: false,
    },
  ],
  (values) => trimmedTemplateValue(values.address),
  ({ text }, t) => {
    const request = (method: string, path: string) => ({ connectionId: CONNECTION, method, path });
    const states: State[] = [
      {
        key: 'on',
        name: t(NAMES.on),
        source: request('GET', text('statePath')),
        path: text('valuePath') || null,
        type: 'boolean',
      },
    ];
    return {
      states: text('statePath') ? states : [],
      actions: [
        {
          key: 'on',
          name: t(NAMES.switchOn),
          request: request(text('method'), text('onPath')),
          sets: [{ state: 'on', value: true }],
        },
        {
          key: 'off',
          name: t(NAMES.switchOff),
          request: request(text('method'), text('offPath')),
          sets: [{ state: 'on', value: false }],
        },
      ],
    };
  },
);

export const HTTP_DEVICE_TEMPLATES: readonly HttpDeviceTemplate[] = [switchHttp];
