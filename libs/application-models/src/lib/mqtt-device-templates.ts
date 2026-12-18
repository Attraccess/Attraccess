import { MqttDeviceDefinitionSchema, type MqttDeviceDefinition, type MqttDeviceDefinitionInput } from './mqtt-device';
import {
  templateReader,
  TEMPLATE_NAMES as NAMES,
  withoutTrailingSlash,
  type CustomDeviceTemplateInput,
  type CustomDeviceTemplateLanguage,
  type CustomDeviceTemplateReader,
  type CustomDeviceTemplateText as Text,
  type CustomDeviceTemplateValues,
} from './device-template-types';

// Starting points for MQTT devices: a template fills the form once and leaves no link behind.

export interface MqttDeviceTemplate {
  id: string;
  name: Text;
  inputs: readonly CustomDeviceTemplateInput[];
  /** What the states and actions are called depends on the administrator's language. */
  build(values: CustomDeviceTemplateValues, language: CustomDeviceTemplateLanguage): MqttDeviceDefinition;
}

type State = NonNullable<MqttDeviceDefinitionInput['states']>[number];
type Action = NonNullable<MqttDeviceDefinitionInput['actions']>[number];
type Fill = (
  value: CustomDeviceTemplateReader,
  t: (text: Text) => string,
) => Omit<MqttDeviceDefinitionInput, 'serverId'>;

function template(
  id: string,
  name: Text,
  inputs: readonly CustomDeviceTemplateInput[],
  fill: Fill,
): MqttDeviceTemplate {
  return {
    id,
    name,
    inputs,
    build: (values, language) =>
      MqttDeviceDefinitionSchema.parse({
        ...fill(templateReader(values, inputs), (text) => text[language]),
        serverId: Number(values.serverId),
      }),
  };
}

const SERVER: CustomDeviceTemplateInput = {
  key: 'serverId',
  name: { en: 'MQTT server', de: 'MQTT-Server' },
  type: 'server',
  required: true,
};

const fromTopic = (topic: string, staleAfterMinutes: number | null = null): State['source'] => ({
  topic,
  staleAfterMinutes,
});

const publish = (key: string, name: string, topic: string, payload: string, replyTopic?: string): Action => ({
  key,
  name,
  request: { topic, payload, retain: false, reply: replyTopic ? { topic: replyTopic } : null },
});

/** Power, energy, voltage and current out of one JSON message. */
const measurements = (
  source: State['source'],
  paths: Record<'power' | 'energy' | 'voltage' | 'current', string>,
  t: (text: Text) => string,
): State[] => [
  { key: 'power', name: t(NAMES.power), source, path: paths.power, type: 'number', unit: 'W' },
  { key: 'energy', name: t(NAMES.energy), source, path: paths.energy, type: 'number', unit: 'kWh', cumulative: true },
  { key: 'voltage', name: t(NAMES.voltage), source, path: paths.voltage, type: 'number', unit: 'V' },
  { key: 'current', name: t(NAMES.current), source, path: paths.current, type: 'number', unit: 'A' },
];

const tasmotaPlug = template(
  'tasmota-plug',
  { en: 'Tasmota plug (MQTT)', de: 'Tasmota-Steckdose (MQTT)' },
  [
    SERVER,
    {
      key: 'topic',
      name: { en: 'Topic of the plug', de: 'Topic der Steckdose' },
      description: {
        en: 'In Tasmota under Configuration, MQTT, "Topic", for example tasmota_1A2B3C.',
        de: 'In Tasmota unter Configuration, MQTT, „Topic“, zum Beispiel tasmota_1A2B3C.',
      },
      type: 'text',
      required: true,
    },
  ],
  ({ text }, t) => {
    const topic = text('topic');
    const [command, state] = [`cmnd/${topic}/POWER`, `stat/${topic}/POWER`];
    return {
      type: 'plug',
      model: 'Tasmota',
      availability: { topic: `tele/${topic}/LWT`, online: 'Online', offline: 'Offline' },
      states: [
        { key: 'on', name: t(NAMES.on), source: fromTopic(state), type: 'boolean', onValue: 'ON', offValue: 'OFF' },
        // Sent every five minutes by default, and more often with PowerDelta.
        ...measurements(
          fromTopic(`tele/${topic}/SENSOR`, 15),
          { power: 'ENERGY.Power', energy: 'ENERGY.Total', voltage: 'ENERGY.Voltage', current: 'ENERGY.Current' },
          t,
        ),
      ],
      actions: [
        publish('on', t(NAMES.switchOn), command, 'ON', state),
        publish('off', t(NAMES.switchOff), command, 'OFF', state),
        publish('toggle', t(NAMES.toggle), command, 'TOGGLE', state),
        // An empty message asks without switching.
        publish('query', t(NAMES.query), command, '', state),
      ],
    };
  },
);

const ZIGBEE_INPUTS: readonly CustomDeviceTemplateInput[] = [
  SERVER,
  {
    key: 'friendlyName',
    name: { en: 'Friendly name of the device', de: '„Friendly name“ des Geräts' },
    description: { en: 'As shown in Zigbee2MQTT.', de: 'Wie in Zigbee2MQTT angezeigt.' },
    type: 'text',
    required: true,
  },
  {
    key: 'baseTopic',
    name: { en: 'Base topic', de: 'Basis-Topic' },
    type: 'text',
    required: true,
    default: 'zigbee2mqtt',
  },
  {
    key: 'availability',
    name: { en: 'Availability is switched on in Zigbee2MQTT', de: '„Availability“ ist in Zigbee2MQTT eingeschaltet' },
    description: {
      en: 'It is off by default. Switched on here only, the device would never count as online.',
      de: 'Standardmäßig ist sie aus. Nur hier eingeschaltet, würde das Gerät nie als online gelten.',
    },
    type: 'boolean',
    required: false,
    default: false,
  },
];

const zigbee = ({ text, flag }: CustomDeviceTemplateReader) => {
  const topic = `${withoutTrailingSlash(text('baseTopic'))}/${text('friendlyName')}`;
  return {
    topic,
    model: 'Zigbee2MQTT',
    availability: flag('availability')
      ? { topic: `${topic}/availability`, path: 'state', online: 'online', offline: 'offline' }
      : null,
  };
};

const zigbeePlug = template(
  'zigbee2mqtt-plug',
  { en: 'Zigbee2MQTT plug', de: 'Zigbee2MQTT-Steckdose' },
  ZIGBEE_INPUTS,
  (values, t) => {
    const { topic, ...device } = zigbee(values);
    const source = fromTopic(topic);
    return {
      ...device,
      type: 'plug',
      states: [
        { key: 'on', name: t(NAMES.on), source, path: 'state', type: 'boolean', onValue: 'ON', offValue: 'OFF' },
        ...measurements(source, { power: 'power', energy: 'energy', voltage: 'voltage', current: 'current' }, t),
      ],
      actions: [
        publish('on', t(NAMES.switchOn), `${topic}/set`, '{"state":"ON"}'),
        publish('off', t(NAMES.switchOff), `${topic}/set`, '{"state":"OFF"}'),
        publish('toggle', t(NAMES.toggle), `${topic}/set`, '{"state":"TOGGLE"}'),
      ],
    };
  },
);

const ZIGBEE_SENSORS: Record<string, (source: State['source'], t: (text: Text) => string) => State[]> = {
  climate: (source, t) => [
    { key: 'temperature', name: t(NAMES.temperature), source, path: 'temperature', type: 'number', unit: '°C' },
    { key: 'humidity', name: t(NAMES.humidity), source, path: 'humidity', type: 'number', unit: '%' },
  ],
  contact: (source, t) => [{ key: 'contact', name: t(NAMES.contact), source, path: 'contact', type: 'boolean' }],
  motion: (source, t) => [{ key: 'occupancy', name: t(NAMES.occupancy), source, path: 'occupancy', type: 'boolean' }],
  leak: (source, t) => [{ key: 'leak', name: t(NAMES.leak), source, path: 'water_leak', type: 'boolean' }],
};

const zigbeeSensor = template(
  'zigbee2mqtt-sensor',
  { en: 'Zigbee2MQTT sensor', de: 'Zigbee2MQTT-Sensor' },
  [
    ...ZIGBEE_INPUTS,
    {
      key: 'measures',
      name: { en: 'What it measures', de: 'Was er misst' },
      type: 'choice',
      required: true,
      default: 'climate',
      options: [
        { value: 'climate', name: { en: 'Temperature and humidity', de: 'Temperatur und Luftfeuchtigkeit' } },
        { value: 'contact', name: { en: 'Door or window contact', de: 'Tür- oder Fensterkontakt' } },
        { value: 'motion', name: NAMES.occupancy },
        { value: 'leak', name: NAMES.leak },
      ],
    },
  ],
  (values, t) => {
    const { topic, ...device } = zigbee(values);
    const source = fromTopic(topic);
    const measured = ZIGBEE_SENSORS[values.text('measures')] ?? ZIGBEE_SENSORS.climate;
    return {
      ...device,
      type: 'sensor',
      states: [
        ...measured(source, t),
        { key: 'battery', name: t(NAMES.battery), source, path: 'battery', type: 'number', unit: '%' },
      ],
    };
  },
);

const PAYLOADS: readonly CustomDeviceTemplateInput[] = [
  { key: 'on', name: { en: 'Text for on', de: 'Text für ein' }, type: 'text', required: true, default: 'ON' },
  { key: 'off', name: { en: 'Text for off', de: 'Text für aus' }, type: 'text', required: true, default: 'OFF' },
];

const switchMqtt = template(
  'switch-mqtt',
  { en: 'Switch (MQTT)', de: 'Schalter (MQTT)' },
  [
    SERVER,
    {
      key: 'commandTopic',
      name: { en: 'Topic that switches', de: 'Topic zum Schalten' },
      type: 'text',
      required: true,
    },
    {
      key: 'stateTopic',
      name: { en: 'Topic with the state', de: 'Topic mit dem Zustand' },
      description: {
        en: 'Leave empty if the device does not tell.',
        de: 'Leer lassen, wenn das Gerät ihn nicht nennt.',
      },
      type: 'text',
      required: false,
    },
    ...PAYLOADS,
  ],
  ({ text }, t) => {
    const [on, off] = [text('on'), text('off')];
    const states: State[] = [
      {
        key: 'on',
        name: t(NAMES.on),
        source: fromTopic(text('stateTopic')),
        type: 'boolean',
        onValue: on,
        offValue: off,
      },
    ];
    return {
      type: 'plug',
      states: text('stateTopic') ? states : [],
      actions: [
        publish('on', t(NAMES.switchOn), text('commandTopic'), on),
        publish('off', t(NAMES.switchOff), text('commandTopic'), off),
      ],
    };
  },
);

const esphome = template(
  'esphome-mqtt',
  { en: 'ESPHome over MQTT', de: 'ESPHome über MQTT' },
  [
    SERVER,
    {
      key: 'prefix',
      name: { en: 'Topic prefix', de: 'Topic-Präfix' },
      description: {
        en: 'topic_prefix in the configuration; without it the name of the device.',
        de: 'topic_prefix in der Konfiguration; sonst der Name des Geräts.',
      },
      type: 'text',
      required: true,
    },
    {
      key: 'switchId',
      name: { en: 'Name of the switch', de: 'Name des Schalters' },
      description: {
        en: 'As in the topic, for example relay in laser/switch/relay/state.',
        de: 'Wie im Topic, zum Beispiel relay in laser/switch/relay/state.',
      },
      type: 'text',
      required: false,
    },
    {
      key: 'powerId',
      name: { en: 'Name of the power sensor (W)', de: 'Name des Leistungssensors (W)' },
      type: 'text',
      required: false,
    },
    {
      key: 'energyId',
      name: { en: 'Name of the energy sensor (kWh)', de: 'Name des Energiesensors (kWh)' },
      type: 'text',
      required: false,
    },
  ],
  ({ text }, t) => {
    const prefix = withoutTrailingSlash(text('prefix'));
    const topic = (kind: string, id: string, end: string) => `${prefix}/${kind}/${id}/${end}`;
    const [relay, power, energy] = [text('switchId'), text('powerId'), text('energyId')];
    const states: State[] = [];
    if (relay) {
      const source = fromTopic(topic('switch', relay, 'state'));
      states.push({ key: 'on', name: t(NAMES.on), source, type: 'boolean', onValue: 'ON', offValue: 'OFF' });
    }
    if (power) {
      const source = fromTopic(topic('sensor', power, 'state'));
      states.push({ key: 'power', name: t(NAMES.power), source, type: 'number', unit: 'W' });
    }
    if (energy) {
      const source = fromTopic(topic('sensor', energy, 'state'));
      states.push({ key: 'energy', name: t(NAMES.energy), source, type: 'number', unit: 'kWh', cumulative: true });
    }
    const command = topic('switch', relay, 'command');
    return {
      type: relay ? 'plug' : 'sensor',
      model: 'ESPHome',
      availability: { topic: `${prefix}/status`, online: 'online', offline: 'offline' },
      states,
      actions: relay
        ? [
            publish('on', t(NAMES.switchOn), command, 'ON'),
            publish('off', t(NAMES.switchOff), command, 'OFF'),
            publish('toggle', t(NAMES.toggle), command, 'TOGGLE'),
          ]
        : [],
    };
  },
);

export const MQTT_DEVICE_TEMPLATES: readonly MqttDeviceTemplate[] = [
  tasmotaPlug,
  zigbeePlug,
  zigbeeSensor,
  switchMqtt,
  esphome,
];
