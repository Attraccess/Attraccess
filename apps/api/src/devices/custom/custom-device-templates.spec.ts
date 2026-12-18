// The templates with what real devices send: each state gets its exact value, and each action sends what the device takes.
import {
  HTTP_DEVICE_PROVIDER,
  HTTP_DEVICE_TEMPLATES,
  MQTT_DEVICE_PROVIDER,
  MQTT_DEVICE_TEMPLATES,
  type CustomDeviceProviderKey,
  type CustomDeviceTemplateInput,
  type CustomDeviceTemplateValues,
  type HttpDeviceTemplate,
  type MqttDeviceTemplate,
} from '@attraccess/application-models';
import {
  MAIN_DEVICE_PART,
  type DeviceActionRequest,
  type DeviceDescription,
  type DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import { DeviceWatchService } from '../device-watch.service';
import { eventually } from '../testing/device-flow-rig.test-fixture';
import { BROKER, CustomDeviceRig, FakeHttpDevice } from './testing/custom-device-rig.test-fixture';

type Sample = {
  values: CustomDeviceTemplateValues;
  /** What the device sends by itself: topic and text. Over HTTP: path and answer. */
  says: Record<string, string>;
  states: Record<string, DeviceValue>;
  /** By action: what is sent, and what the device answers to it, if it does. */
  actions: Record<string, { sends: string[]; answers?: [topic: string, text: string] }>;
  outcome?: 'sent' | 'confirmed';
};

const zigbeeSensor = (measures: string, message: object, states: Record<string, DeviceValue>): Sample => ({
  values: { serverId: BROKER, friendlyName: 'Door', measures },
  says: { 'zigbee2mqtt/Door': JSON.stringify({ linkquality: 120, voltage: 2995, ...message }) },
  states,
  actions: {},
});

const relay = 'stat/tasmota_1A2B3C/POWER';
const SAMPLES: Record<string, Sample[]> = {
  'tasmota-plug': [
    {
      values: { serverId: BROKER, topic: 'tasmota_1A2B3C' },
      says: {
        'tele/tasmota_1A2B3C/LWT': 'Online',
        [relay]: 'ON',
        'tele/tasmota_1A2B3C/SENSOR':
          '{"Time":"2026-03-14T10:20:30","ENERGY":{"TotalStartTime":"2025-11-02T09:12:44","Total":12.345,"Yesterday":0.512,"Today":0.204,"Period":3,"Power":42,"ApparentPower":50,"ReactivePower":27,"Factor":0.84,"Voltage":231,"Current":0.216}}',
      },
      states: { on: true, power: 42, energy: 12.345, voltage: 231, current: 0.216 },
      actions: {
        on: { sends: ['cmnd/tasmota_1A2B3C/POWER', 'ON'], answers: [relay, 'ON'] },
        off: { sends: ['cmnd/tasmota_1A2B3C/POWER', 'OFF'], answers: [relay, 'OFF'] },
        toggle: { sends: ['cmnd/tasmota_1A2B3C/POWER', 'TOGGLE'], answers: [relay, 'OFF'] },
        query: { sends: ['cmnd/tasmota_1A2B3C/POWER', ''], answers: [relay, 'ON'] },
      },
      outcome: 'confirmed',
    },
  ],
  'zigbee2mqtt-plug': [
    {
      values: { serverId: BROKER, friendlyName: 'Laser plug', availability: true },
      says: {
        'zigbee2mqtt/Laser plug/availability': '{"state":"online"}',
        'zigbee2mqtt/Laser plug':
          '{"child_lock":"UNLOCK","current":0.06,"energy":4.21,"indicator_mode":"off/on","linkquality":102,"power":13.5,"power_outage_memory":"restore","state":"OFF","voltage":230}',
      },
      states: { on: false, power: 13.5, energy: 4.21, voltage: 230, current: 0.06 },
      actions: {
        on: { sends: ['zigbee2mqtt/Laser plug/set', '{"state":"ON"}'] },
        off: { sends: ['zigbee2mqtt/Laser plug/set', '{"state":"OFF"}'] },
        toggle: { sends: ['zigbee2mqtt/Laser plug/set', '{"state":"TOGGLE"}'] },
      },
    },
  ],
  'zigbee2mqtt-sensor': [
    zigbeeSensor(
      'climate',
      { battery: 97, humidity: 48.31, pressure: 1003.2, temperature: 21.54 },
      { temperature: 21.54, humidity: 48.31, battery: 97 },
    ),
    zigbeeSensor('contact', { battery: 100, contact: false }, { contact: false, battery: 100 }),
    zigbeeSensor('motion', { battery: 88, illuminance: 12, occupancy: true }, { occupancy: true, battery: 88 }),
    zigbeeSensor('leak', { battery: 100, battery_low: false, water_leak: true }, { leak: true, battery: 100 }),
  ],
  'switch-http': [
    {
      // A Shelly of the first generation.
      values: {
        onPath: '/relay/0?turn=on',
        offPath: '/relay/0?turn=off',
        statePath: '/relay/0',
        valuePath: 'ison',
      },
      says: { '/relay/0': '{"ison":true,"has_timer":false,"timer_started":0,"overpower":false,"source":"http"}' },
      states: { on: true },
      actions: {
        on: { sends: ['GET', '/relay/0?turn=on'] },
        off: { sends: ['GET', '/relay/0?turn=off'] },
      },
      outcome: 'confirmed',
    },
  ],
  'switch-mqtt': [
    {
      values: { serverId: BROKER, commandTopic: 'lamp/set', stateTopic: 'lamp', on: 'an', off: 'aus' },
      says: { lamp: 'an' },
      states: { on: true },
      actions: { on: { sends: ['lamp/set', 'an'] }, off: { sends: ['lamp/set', 'aus'] } },
    },
  ],
  'esphome-mqtt': [
    {
      values: { serverId: BROKER, prefix: 'laser', switchId: 'relay', powerId: 'power', energyId: 'energy' },
      says: {
        'laser/status': 'online',
        'laser/switch/relay/state': 'ON',
        'laser/sensor/power/state': '42.5',
        'laser/sensor/energy/state': '1.234',
      },
      states: { on: true, power: 42.5, energy: 1.234 },
      actions: {
        on: { sends: ['laser/switch/relay/command', 'ON'] },
        off: { sends: ['laser/switch/relay/command', 'OFF'] },
        toggle: { sends: ['laser/switch/relay/command', 'TOGGLE'] },
      },
    },
  ],
};

/** A template with the provider whose devices it makes. */
type Offered = (HttpDeviceTemplate | MqttDeviceTemplate) & { provider: CustomDeviceProviderKey };

const TEMPLATES: readonly Offered[] = [
  ...HTTP_DEVICE_TEMPLATES.map((template): Offered => ({ ...template, provider: HTTP_DEVICE_PROVIDER })),
  ...MQTT_DEVICE_TEMPLATES.map((template): Offered => ({ ...template, provider: MQTT_DEVICE_PROVIDER })),
];

const REQUEST = {
  part: MAIN_DEVICE_PART,
  arguments: {},
  origin: 'flow',
  executionId: '00000000-0000-4000-8000-000000000001',
  correlationId: null,
  flow: null,
} satisfies Partial<DeviceActionRequest>;

describe('devices made from a template', () => {
  let rig: CustomDeviceRig;
  let watch: DeviceWatchService;
  let web: FakeHttpDevice;

  beforeEach(async () => {
    rig = new CustomDeviceRig();
    watch = new DeviceWatchService(rig.registry);
    web = await new FakeHttpDevice().start();
  });

  afterEach(async () => {
    watch.onModuleDestroy();
    rig.stop();
    await web.stop();
  });

  const make = async (template: Offered, { values, says }: Sample) => {
    web.answer = ({ url }, response) => response.end(says[url] ?? '{"ison":true}');
    const built = template.build({ address: web.url, ...values }, 'en');
    const deviceId =
      template.provider === HTTP_DEVICE_PROVIDER
        ? await rig.addHttp(built as never)
        : await rig.addMqtt(built as never);
    const { parts } = (await providerOf(template).describe(deviceId)) as DeviceDescription;
    return { deviceId, part: parts[0] };
  };
  const providerOf = ({ provider }: Offered) => (provider === HTTP_DEVICE_PROVIDER ? rig.http : rig.mqtt);

  /** Over HTTP method and path, over MQTT topic and text. */
  const lastSent = (): unknown[] => {
    const message = rig.broker.published.at(-1);
    const request = web.requests.at(-1);
    return message ? [message.topic, message.payload] : [request?.method, request?.url];
  };

  const cases = TEMPLATES.flatMap((template) =>
    (SAMPLES[template.id] ?? [null]).map((sample) => ({
      id: template.id,
      measures: sample?.values.measures ?? '',
      template,
      sample,
    })),
  );

  it.each(cases)('$id $measures reads every state', async ({ template, sample }) => {
    if (!sample) throw new Error('Add what this device sends and takes to the samples.');
    const { deviceId, part } = await make(template, sample);
    expect(part.states.map(({ key }) => key)).toEqual(Object.keys(sample.states));
    watch.watch(template.provider, deviceId);
    await eventually(() => expect(rig.broker.filters(BROKER).length + web.requests.length).toBeGreaterThan(0));
    for (const [topic, text] of Object.entries(sample.says)) rig.broker.send(BROKER, topic, text);
    await eventually(() => {
      const model = watch.model(template.provider, deviceId);
      for (const [key, value] of Object.entries(sample.states)) {
        expect(model?.reading(MAIN_DEVICE_PART, key)).toMatchObject({ available: true, value, reason: null });
      }
      expect(model?.health.state).toBe('reachable');
    });
  });

  it.each(cases)('$id $measures does every action', async ({ template, sample }) => {
    if (!sample) throw new Error('Add what this device sends and takes to the samples.');
    const { deviceId, part } = await make(template, sample);
    expect(part.actions.map(({ key }) => key)).toEqual(Object.keys(sample.actions));
    for (const [action, { sends, answers }] of Object.entries(sample.actions)) {
      rig.broker.onPublish = () => answers && rig.broker.send(BROKER, ...answers);
      const { outcome } = await providerOf(template).execute({ ...REQUEST, deviceId, action });
      expect([action, outcome, ...lastSent()]).toEqual([action, sample.outcome ?? 'sent', ...sends]);
    }
  });

  it('are tried with everything a sensor can measure', () => {
    const { inputs = [] as readonly CustomDeviceTemplateInput[] } =
      MQTT_DEVICE_TEMPLATES.find(({ id }) => id === 'zigbee2mqtt-sensor') ?? {};
    const choices = inputs.find(({ key }) => key === 'measures')?.options?.map(({ value }) => value);
    expect(SAMPLES['zigbee2mqtt-sensor'].map(({ values }) => values.measures)).toEqual(choices);
  });
});
