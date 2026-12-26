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

/** An action after which the device stays on or off, so it can be done again after an interruption. */
const switchTo = (isOn: boolean, action: Action): Action => ({ ...action, sets: [{ state: 'on', value: isOn }] });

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
      picture: { logo: 'tasmota' },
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
        switchTo(true, publish('on', t(NAMES.switchOn), command, 'ON', state)),
        switchTo(false, publish('off', t(NAMES.switchOff), command, 'OFF', state)),
        publish('toggle', t(NAMES.toggle), command, 'TOGGLE', state),
        // An empty message asks without switching.
        publish('query', t(NAMES.query), command, '', state),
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
      states: text('stateTopic') ? states : [],
      actions: [
        switchTo(true, publish('on', t(NAMES.switchOn), text('commandTopic'), on)),
        switchTo(false, publish('off', t(NAMES.switchOff), text('commandTopic'), off)),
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
      picture: { logo: 'esphome' },
      availability: { topic: `${prefix}/status`, online: 'online', offline: 'offline' },
      states,
      actions: relay
        ? [
            switchTo(true, publish('on', t(NAMES.switchOn), command, 'ON')),
            switchTo(false, publish('off', t(NAMES.switchOff), command, 'OFF')),
            publish('toggle', t(NAMES.toggle), command, 'TOGGLE'),
          ]
        : [],
    };
  },
);

export const MQTT_DEVICE_TEMPLATES: readonly MqttDeviceTemplate[] = [tasmotaPlug, switchMqtt, esphome];
