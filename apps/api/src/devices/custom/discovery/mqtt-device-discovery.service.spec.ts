import { MqttDeviceDefinitionSchema, type MqttDeviceState } from '@attraccess/application-models';
import { Socket } from 'node:net';
import type { DiscoveredDeviceDto } from '../dto/discovery.dto';
import { readingOf } from '../model/state-value';
import { ACTOR, BROKER, CustomDeviceRig } from '../testing/custom-device-rig.test-fixture';
import { FakeMqttBroker } from '../testing/fake-mqtt-broker.test-fixture';
import { MqttTopicsService } from '../mqtt/mqtt-topics.service';
import { UNSUPPORTED } from './unsupported';

/** Until the check holds, or fails after two seconds. */
async function eventually(check: () => Promise<void>): Promise<void> {
  for (const end = Date.now() + 2_000; ; await new Promise((resolve) => setTimeout(resolve, 10))) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > end) throw error;
    }
  }
}

describe('MqttDeviceDiscoveryService', () => {
  let rig: CustomDeviceRig;
  beforeEach(() => {
    rig = new CustomDeviceRig();
  });
  afterEach(() => rig.stop());

  const announce = (topic: string, payload: unknown) => rig.broker.send(BROKER, topic, payload, true);
  const discover = async (more: object = {}) => (await rig.discovery.discover(more)).devices;
  /** The device of one entity, announced as `component`. */
  const found = async (component: string, config: object): Promise<DiscoveredDeviceDto> => {
    announce(`homeassistant/${component}/thing/config`, { name: 'Thing', uniq_id: 'thing', ...config });
    const [device] = await discover();
    if (device.definition) expect(MqttDeviceDefinitionSchema.parse(device.definition)).toEqual(device.definition);
    return device;
  };
  const reasons = ({ unsupported }: DiscoveredDeviceDto) =>
    unsupported.map(({ reason }) => Object.entries(UNSUPPORTED).find(([, text]) => text.en === reason.en)?.[0]);

  it('makes one device of everything that names the same device', async () => {
    const dev = { ids: ['DC4F22'], name: 'Laser plug', mf: 'Tasmota', mdl: 'Sonoff' };
    announce('homeassistant/switch/DC4F22_RL_1/config', {
      name: null,
      uniq_id: 'DC4F22_RL_1',
      '~': 'tele/plug',
      stat_t: '~/STATE',
      cmd_t: 'cmnd/plug/POWER',
      val_tpl: '{{ value_json.POWER }}',
      pl_off: 'OFF',
      pl_on: 'ON',
      avty_t: '~/LWT',
      pl_avail: 'Online',
      pl_not_avail: 'Offline',
      dev,
    });
    announce('homeassistant/sensor/DC4F22_energy/config', {
      name: 'Energy',
      uniq_id: 'DC4F22_energy',
      stat_t: 'tele/plug/SENSOR',
      val_tpl: "{{ value_json['ENERGY'].Total }}",
      unit_of_meas: 'kWh',
      stat_cla: 'total_increasing',
      exp_aft: 301,
      avty: [{ t: 'tele/plug/LWT', pl_avail: 'Online', pl_not_avail: 'Offline' }],
      device: { identifiers: 'DC4F22' },
    });
    announce('homeassistant/climate/DC4F22_x/config', { name: 'Heating', dev });
    const [device, ...others] = await discover();
    expect(others).toEqual([]);
    expect(device).toMatchObject({
      discoveryId: `${BROKER}:DC4F22`,
      serverId: BROKER,
      serverName: 'Workshop broker',
      name: 'Laser plug',
      notes: [],
      alreadyAdded: [],
      unsupported: [{ name: 'Heating', component: 'climate', reason: UNSUPPORTED.component }],
    });
    expect(device.definition).toMatchObject({
      discoveryId: 'DC4F22',
      serverId: BROKER,
      availability: { topic: 'tele/plug/LWT', path: null, online: 'Online', offline: 'Offline' },
      states: [
        {
          key: 'DC4F22_energy',
          name: 'Energy',
          type: 'number',
          unit: 'kWh',
          cumulative: true,
          path: "['ENERGY'].Total",
          source: { topic: 'tele/plug/SENSOR', staleAfterMinutes: 6, qos: 0 },
        },
        { key: 'DC4F22_RL_1', name: 'On', type: 'boolean', path: 'POWER', onValue: 'ON', offValue: 'OFF' },
      ],
      actions: [
        { name: 'Switch on', request: { topic: 'cmnd/plug/POWER', payload: 'ON', qos: 0, retain: false } },
        { name: 'Switch off', request: { payload: 'OFF' } },
      ],
    });
  });

  it('adds a found device that works, and then knows it', async () => {
    const { definition, name } = await found('switch', { stat_t: 'plug/state', cmd_t: 'plug/set' });
    const id = await rig.addMqtt(definition as never, name);
    await expect(
      rig.mqtt.execute({ deviceId: id, part: 'main', action: 'thing_on', arguments: {} } as never),
    ).resolves.toEqual({ outcome: 'sent' });
    expect(rig.broker.published).toMatchObject([{ topic: 'plug/set', payload: 'ON' }]);
    expect((await discover())[0].alreadyAdded).toEqual([{ id, name: 'Thing' }]);
    await rig.mqttDevices.update(id, name, { serverId: BROKER }, ACTOR);
    expect((await discover())[0].alreadyAdded).toEqual([]);
  });

  it('reads the announcement of a whole device', async () => {
    announce('homeassistant/device/0AFFD2/config', {
      dev: { ids: '0AFFD2', name: 'Kitchen' },
      o: { name: 'bla2mqtt' },
      '~': 'sensorBedroom',
      state_topic: '~/state',
      qos: 2,
      cmps: {
        temperature: {
          p: 'sensor',
          dev_cla: 'temperature',
          unit_of_meas: '°C',
          val_tpl: '{{ value_json.t }}',
          name: 'T',
        },
        own: { p: 'binary_sensor', stat_t: 'own/~', name: 'Own' },
        gone: { p: 'sensor' },
      },
    });
    const [{ definition, name }] = await discover();
    expect(name).toBe('Kitchen');
    expect(definition?.states).toMatchObject([
      { key: 'own', type: 'boolean', source: { topic: 'own/sensorBedroom', qos: 2 } },
      { key: 'temperature', type: 'number', unit: '°C', path: 't', source: { topic: 'sensorBedroom/state', qos: 2 } },
    ]);
  });

  it('looks under another prefix, also with a node in the topic, and names things in German', async () => {
    announce('my/ha/button/node/restart/config', {
      cmd_t: 'restart',
      dev: { ids: ['a'], name: 'Pumpe' },
      name: 'Neustart',
    });
    const [{ definition }] = await discover({ prefix: 'my/ha', language: 'de' });
    expect(definition?.actions).toMatchObject([
      { key: 'restart_press', name: 'Neustart: Drücken', request: { topic: 'restart', payload: 'PRESS' } },
    ]);
  });

  it('ignores announcements that were taken back, moved or cannot be read', async () => {
    announce('homeassistant/switch/a/config', '');
    announce('homeassistant/switch/b/config', { migrate_discovery: true });
    announce('homeassistant/switch/c/config', 'no json');
    announce('homeassistant/switch/d/config', [1]);
    await expect(discover()).resolves.toEqual([]);
    expect(rig.broker.filters(BROKER)).toEqual([]);
  });

  it('puts together what is linked only through a third entity', async () => {
    const entity = (id: string, dev: object) =>
      announce(`homeassistant/button/${id}/config`, { name: id, cmd_t: id, uniq_id: id, dev: { name: 'One', ...dev } });
    entity('a', { ids: ['x'] });
    entity('b', { cns: [['mac', '02:5b']] });
    entity('c', { ids: ['x'], cns: [['mac', '02:5b']] });
    const devices = await discover();
    expect(devices).toHaveLength(1);
    expect(devices[0].definition?.actions).toHaveLength(3);
  });

  describe('on several servers', () => {
    const [FIRST, SECOND, THIRD] = [BROKER, 2, 3];
    let several: CustomDeviceRig;
    beforeEach(() => {
      several = new CustomDeviceRig(new FakeMqttBroker(FIRST, SECOND, THIRD));
      several.serverRecords.push({ id: SECOND, name: 'Roof broker' }, { id: THIRD, name: 'Cellar broker' });
    });
    afterEach(() => several.stop());

    const plug = (id: string, name: string) => ({
      name,
      uniq_id: id,
      stat_t: `${id}/state`,
      cmd_t: `${id}/set`,
      dev: { ids: [id], name },
    });
    const announceOn = (serverId: number, id: string, name = id) =>
      several.broker.send(serverId, `homeassistant/switch/${id}/config`, plug(id, name), true);

    it('lists what every server announces, each with the server, and a device found twice twice', async () => {
      announceOn(FIRST, 'same', 'Plug');
      announceOn(SECOND, 'same', 'Plug');
      announceOn(SECOND, 'roof', 'Roof lamp');
      several.broker.disconnect(THIRD);
      const result = await several.discovery.discover({});
      expect(
        result.devices.map(({ discoveryId, serverId, serverName, name }) => [discoveryId, serverId, serverName, name]),
      ).toEqual([
        ['1:same', FIRST, 'Workshop broker', 'Plug'],
        ['2:same', SECOND, 'Roof broker', 'Plug'],
        ['2:roof', SECOND, 'Roof broker', 'Roof lamp'],
      ]);
      expect(new Set(result.devices.map(({ discoveryId }) => discoveryId)).size).toBe(3);
      // The definition of a device goes to the server it was found on, and stores the id of the device alone.
      const roof = result.devices.find(({ serverId, name }) => serverId === SECOND && name === 'Roof lamp');
      expect(roof?.definition).toMatchObject({
        discoveryId: 'roof',
        serverId: SECOND,
      });
      expect(result.servers).toEqual([
        { id: FIRST, name: 'Workshop broker', problem: null },
        { id: SECOND, name: 'Roof broker', problem: null },
        { id: THIRD, name: 'Cellar broker', problem: 'broker_disconnected' },
      ]);
      expect(result.reason).toBeNull();
    });

    it('knows a device only on the server it was added for', async () => {
      announceOn(FIRST, 'same', 'Plug');
      announceOn(SECOND, 'same', 'Plug');
      const first = (await several.discovery.discover({})).devices.find(({ serverId }) => serverId === FIRST);
      const id = await several.addMqtt(first?.definition as never, 'Plug');
      const added = (await several.discovery.discover({})).devices.map(({ serverId, alreadyAdded }) => [
        serverId,
        alreadyAdded,
      ]);
      expect(added).toEqual([
        [FIRST, [{ id, name: 'Plug' }]],
        [SECOND, []],
      ]);
    });

    it('does not wait longer than it listens for a server that does not answer', async () => {
      announceOn(FIRST, 'a', 'Plug');
      // Like a server behind a firewall: the connection would only give up after ten seconds.
      const connect = several.broker.service.connect.bind(several.broker.service);
      jest
        .spyOn(several.broker.service, 'connect')
        .mockImplementation((serverId: number, keepTrying?: boolean) =>
          serverId === THIRD ? new Promise<void>(() => undefined) : connect(serverId, keepTrying),
        );
      several.discovery.listenMs = 200;
      const started = Date.now();
      const result = await several.discovery.discover({});
      expect(Date.now() - started).toBeLessThan(2_000);
      expect(result.devices.map(({ serverId }) => serverId)).toEqual([FIRST]);
      expect(result.servers.map(({ id, problem }) => [id, problem])).toEqual([
        [FIRST, null],
        [SECOND, null],
        [THIRD, 'broker_disconnected'],
      ]);
      expect(result.reason).toBeNull();
    });

    it('does not stop at a server whose search fails', async () => {
      announceOn(FIRST, 'a', 'Plug');
      const listen = jest.spyOn(several.topics, 'listen');
      listen.mockImplementation((serverId: number, ...rest) => {
        if (serverId === SECOND) throw new Error('broken');
        return MqttTopicsService.prototype.listen.call(several.topics, serverId, ...(rest as [string, null, never]));
      });
      const result = await several.discovery.discover({});
      expect(result.devices.map(({ serverId }) => serverId)).toEqual([FIRST]);
      expect(result.servers.map(({ id, problem }) => [id, problem])).toEqual([
        [FIRST, null],
        [SECOND, 'search_failed'],
        [THIRD, null],
      ]);
      expect(result.reason).toBeNull();
    });
  });

  it('says when no server is connected, and when there is none', async () => {
    rig.broker.disconnect(BROKER);
    await expect(rig.discovery.discover({})).resolves.toEqual({
      devices: [],
      servers: [{ id: BROKER, name: 'Workshop broker', problem: 'broker_disconnected' }],
      reason: 'broker_disconnected',
    });
    rig.serverRecords.length = 0;
    await expect(rig.discovery.discover({})).resolves.toEqual({ devices: [], servers: [], reason: 'no_mqtt_servers' });
  });

  describe('kinds of entities', () => {
    it('light with a brightness of its own', async () => {
      const { definition, unsupported } = await found('light', {
        cmd_t: 'l/set',
        stat_t: 'l/state',
        stat_val_tpl: '{{ value_json.s }}',
        pl_on: true,
        pl_off: false,
        bri_cmd_t: 'l/bri/set',
        bri_stat_t: 'l/bri',
        bri_scl: 100,
        rgb_cmd_t: 'l/rgb',
      });
      expect(definition?.states).toMatchObject([
        // A JSON true is "True" for Home Assistant and one of the usual texts here.
        { key: 'thing', type: 'boolean', path: 's', onValue: null, offValue: null },
        { key: 'thing_brightness', type: 'number', source: { topic: 'l/bri' } },
      ]);
      expect(definition?.actions).toMatchObject([
        { key: 'thing_on', request: { payload: 'True' } },
        { key: 'thing_off', request: { payload: 'False' } },
        {
          key: 'thing_set_brightness',
          request: { topic: 'l/bri/set', payload: '{{args.value}}' },
          arguments: [{ key: 'value', type: 'number', min: 0, max: 100, step: 1 }],
        },
      ]);
      expect(unsupported).toMatchObject([{ reason: UNSUPPORTED.light_colors }]);
    });

    it('contact whose JSON false means on', async () => {
      const { definition } = await found('binary_sensor', {
        stat_t: 'door',
        val_tpl: '{{ value_json.contact }}',
        pl_on: false,
        pl_off: true,
      });
      const state = definition?.states[0] as MqttDeviceState;
      const read = (text: string) => readingOf(state, text, { observedAt: 'now' }).value;
      expect([read('{"contact":false}'), read('{"contact":true}'), read('{"contact":5}')]).toEqual([true, false, null]);
    });

    it('light that speaks JSON', async () => {
      const { definition, unsupported } = await found('light', {
        schema: 'json',
        cmd_t: 'l/set',
        stat_t: 'l',
        brightness: true,
        sup_clrm: ['color_temp'],
      });
      expect(definition?.states).toMatchObject([
        { type: 'boolean', path: 'state', onValue: 'ON' },
        { type: 'number', path: 'brightness' },
      ]);
      expect(definition?.actions.map(({ request }) => request)).toMatchObject([
        { payload: '{"state":"ON"}' },
        { payload: '{"state":"OFF"}' },
        { payload: '{"state":"ON","brightness":{{args.value}}}' },
      ]);
      expect(unsupported).toHaveLength(1);
      const plain = await found('light', { schema: 'json', cmd_t: 'l/set' });
      expect(plain.definition).toMatchObject({ states: [], actions: [{}, {}] });
    });

    it('says what stays after a switch or a light was set, and nothing for a cover, a lock or a button', async () => {
      const setBy = async (component: string, config: object) => {
        const { definition } = await found(component, { cmd_t: 'x/set', stat_t: 'x', ...config });
        // Taken back, so the next one is alone again.
        rig.broker.send(BROKER, `homeassistant/${component}/thing/config`, '', true);
        return definition?.actions.map(({ key, sets }) => [key, sets]);
      };
      const switched = [
        ['thing_on', [{ state: 'thing', value: true, argument: null }]],
        ['thing_off', [{ state: 'thing', value: false, argument: null }]],
      ];
      const brightness = { state: 'thing_brightness', value: null, argument: 'value' };
      expect(await setBy('switch', {})).toEqual(switched);
      expect(await setBy('light', { bri_cmd_t: 'x/bri/set', bri_stat_t: 'x/bri' })).toEqual([
        ...switched,
        ['thing_set_brightness', [brightness]],
      ]);
      expect(await setBy('light', { schema: 'json', brightness: true })).toEqual([
        ...switched,
        ['thing_set_brightness', [brightness, { state: 'thing', value: true, argument: null }]],
      ]);
      for (const component of ['cover', 'lock', 'button']) {
        const actions = await setBy(component, {});
        expect(actions?.length).toBeGreaterThan(0);
        expect(actions?.every(([, sets]) => sets?.length === 0)).toBe(true);
      }
    });

    it('sensor of every type', async () => {
      const typeOf = async (config: object) =>
        (await found('sensor', { stat_t: 's', ...config })).definition?.states[0];
      await expect(typeOf({})).resolves.toMatchObject({ type: 'text', path: null });
      await expect(typeOf({ stat_cla: 'measurement' })).resolves.toMatchObject({ type: 'number', cumulative: false });
      await expect(typeOf({ dev_cla: 'timestamp' })).resolves.toMatchObject({ type: 'datetime' });
      await expect(typeOf({ dev_cla: 'enum', ops: ['a', 'b'] })).resolves.toMatchObject({
        type: 'enum',
        options: [
          { value: 'a', match: 'a' },
          { value: 'b', match: 'b' },
        ],
      });
      expect(reasons(await found('sensor', { stat_t: 's', dev_cla: 'enum' }))).toEqual(['incomplete']);
    });

    it('cover', async () => {
      const { definition } = await found('cover', {
        cmd_t: 'c/set',
        stat_t: 'c',
        pl_stop: null,
        pos_t: 'c/pos',
        set_pos_t: 'c/pos/set',
        set_pos_tpl: '{"position": {{ value }} }',
        stat_clsd: 'zu',
      });
      expect(definition?.states).toMatchObject([
        { type: 'enum', options: expect.arrayContaining([expect.objectContaining({ value: 'closed', match: 'zu' })]) },
        { key: 'thing_position', type: 'number', unit: '%' },
      ]);
      expect(definition?.actions).toMatchObject([
        { key: 'thing_open', request: { payload: 'OPEN' } },
        { key: 'thing_close', request: { payload: 'CLOSE' } },
        {
          key: 'thing_set_position',
          request: { payload: '{"position": {{args.value}} }' },
          arguments: [{ min: 0, max: 100, unit: '%' }],
        },
      ]);
    });

    it('cover with a position that runs the other way and slats', async () => {
      const device = await found('cover', {
        pos_t: 'p',
        set_pos_t: 'p/set',
        pos_open: 0,
        pos_clsd: 255,
        tilt_cmd_t: 't',
      });
      expect(device.definition).toMatchObject({
        states: [{ unit: null }],
        actions: [{ arguments: [{ min: 0, max: 255, unit: null }] }],
      });
      expect(reasons(device)).toEqual(['tilt']);
    });

    it('lock', async () => {
      const { definition } = await found('lock', { cmd_t: 'l/set', stat_t: 'l', pl_open: 'OPEN', stat_jam: 'STUCK' });
      expect(definition?.states[0].options).toContainEqual({ value: 'jammed', name: 'Jammed', match: 'STUCK' });
      expect(definition?.actions.map(({ key }) => key)).toEqual(['thing_lock', 'thing_unlock', 'thing_open']);
      expect(reasons(await found('lock', { cmd_t: 'l/set', cod_form: '^\\d{4}$' }))).toEqual(['code']);
    });

    it('number and select', async () => {
      const number = await found('number', { cmd_t: 'n/set', stat_t: 'n', max: 50, step: 0.5, unit_of_meas: 's' });
      expect(number.definition).toMatchObject({
        states: [{ type: 'number', unit: 's' }],
        actions: [{ key: 'thing_set', arguments: [{ min: 1, max: 50, step: 0.5, unit: 's' }] }],
      });
      rig.broker.send(BROKER, 'homeassistant/number/thing/config', '', true);
      const select = await found('select', { cmd_t: 'm/set', stat_t: 'm', ops: ['Eco', 'Full'] });
      expect(select.definition).toMatchObject({
        states: [{ type: 'enum' }],
        actions: [{ arguments: [{ type: 'choice', options: [{ value: 'Eco' }, { value: 'Full' }] }] }],
      });
    });

    it.each([
      ['sensor', { stat_t: 's', val_tpl: '{{ value | float }}' }, 'template'],
      ['sensor', { stat_t: 's', val_tpl: '{{ value_json.a | round(1) }}' }, 'template'],
      ['sensor', { stat_t: 's', val_tpl: '{% if value %}1{% endif %}' }, 'template'],
      ['sensor', { stat_t: 's', e: '' }, 'encoding'],
      ['sensor', {}, 'incomplete'],
      ['sensor', { stat_t: 's/#' }, 'incomplete'],
      ['binary_sensor', { stat_t: 's', off_dly: 5 }, 'off_delay'],
      ['light', { schema: 'template', cmd_t: 'l' }, 'light_commands'],
      ['light', { cmd_t: 'l', on_cmd_type: 'brightness' }, 'light_commands'],
      ['button', { cmd_t: 'b', cmd_tpl: '{{ value | upper }}' }, 'command_template'],
      ['cover', {}, 'incomplete'],
      ['vacuum', { cmd_t: 'v' }, 'component'],
    ])('does not guess: %s %j', async (component, config, reason) => {
      const device = await found(component, config);
      expect(device.definition).toBeNull();
      expect(reasons(device)).toEqual([reason]);
    });
  });

  describe('being online', () => {
    const bridge = { topic: 'z2m/bridge/state', value_template: '{{ value_json.state }}' };
    const own = { topic: 'z2m/plug/availability', value_template: '{{ value_json.state }}' };

    it("uses the device's own topic when every one can say it is offline, and says what is left out", async () => {
      const device = await found('sensor', { stat_t: 's', availability: [bridge, own], availability_mode: 'all' });
      expect(device.definition?.availability).toMatchObject({ topic: own.topic, path: 'state', online: 'online' });
      expect(device.notes[0].en).toContain('Only the topic in the definition');
    });

    it.each([
      { availability: [bridge, own], availability_mode: 'any' },
      { availability: [bridge, own] },
      { availability: [{ topic: 'a', value_template: '{{ value | upper }}' }] },
      { availability: [{ topic: 'a/#' }] },
    ])('takes over nothing that one topic cannot say: %j', async (config) => {
      const device = await found('sensor', { stat_t: 's', ...config });
      expect(device.definition?.availability).toBeNull();
      expect(device.notes[0].en).toContain('cannot be taken over');
    });
  });

  describe('pictures', () => {
    const plug = (more: object = {}) =>
      announce('homeassistant/switch/plug/config', {
        uniq_id: 'plug',
        cmd_t: 'zigbee2mqtt/plug/set',
        stat_t: 'zigbee2mqtt/plug',
        o: { name: 'Zigbee2MQTT' },
        dev: { ids: 'plug', name: 'Plug', mf: 'Xiaomi', mdl: 'Mi smart plug', mdl_id: 'ZNCZ02LM', ...more },
      });
    const recognised = { logo: 'zigbee2mqtt' };

    it('names them for a found device and hands them over with what would be added', async () => {
      plug();
      const [device] = await discover();
      expect(device.picture).toMatchObject({ provider: 'mqtt', ...recognised });
      expect(device.definition?.picture).toEqual(recognised);
      await rig.pictures.service.settled();
    });

    it('gives a Zigbee2MQTT device the bundled logo and makes no request to anyone', async () => {
      const requests = [jest.spyOn(globalThis, 'fetch'), jest.spyOn(Socket.prototype, 'connect')];
      plug();
      const [device] = await discover();
      const subject = { provider: 'mqtt', deviceId: 'a', picture: device.definition?.picture };
      await rig.pictures.service.view(subject);
      await rig.pictures.service.settled();
      expect((await rig.pictures.service.view(subject)).images).toEqual([expect.objectContaining({ source: 'logo' })]);
      // Also not for a product picture, should one ever be asked for.
      const request = { kind: 'product' as const, key: 'ZNCZ02LM', signal: new AbortController().signal };
      expect(await rig.mqtt.picture(request)).toBeNull();
      for (const spy of requests) {
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
      }
    });

    it('looks up devices that were added before, without changing anything else', async () => {
      const id = await rig.addMqtt({ serverId: BROKER, discoveryId: 'plug' });
      plug();
      await rig.pictureLookup.lookUp(BROKER);
      expect((await rig.mqttDevices.record(id))?.definition).toMatchObject({
        picture: recognised,
        discoveryId: 'plug',
      });
      expect(rig.recorded.map(({ action }) => action)).toEqual(['custom_device.created']);
    });

    describe('without being asked', () => {
      const picture = async (id: string) => (await rig.mqttDevices.record(id))?.definition.picture;
      const connected = () => rig.pictureLookup.connectionChanged({ serverId: BROKER, connected: true } as never);

      it('looks them up after a start, and stops listening', async () => {
        const id = await rig.addMqtt({ serverId: BROKER, discoveryId: 'plug' });
        plug();
        rig.pictureLookup.onApplicationBootstrap();
        await eventually(async () => expect(await picture(id)).toEqual(recognised));
        expect(rig.broker.filters(BROKER)).toEqual([]);
      });

      it('looks them up once their server is connected, and not at every reconnect', async () => {
        const id = await rig.addMqtt({ serverId: BROKER, discoveryId: 'plug' });
        const strange = await rig.addMqtt({ serverId: BROKER, discoveryId: 'strange' });
        plug();
        await connected();
        expect([await picture(id), await picture(strange)]).toEqual([recognised, undefined]);
        const listen = jest.spyOn(rig.topics, 'listen');
        await connected();
        expect(listen).not.toHaveBeenCalled();
        rig.pictureLookup.serverChanged({ serverId: BROKER });
        await connected();
        expect(listen).toHaveBeenCalled();
      });

      it('looks again when nothing was announced yet', async () => {
        const id = await rig.addMqtt({ serverId: BROKER, discoveryId: 'plug' });
        await connected();
        plug();
        await connected();
        expect(await picture(id)).toEqual(recognised);
      });

      it('looks again when the connection was lost meanwhile', async () => {
        const strange = await rig.addMqtt({ serverId: BROKER, discoveryId: 'strange' });
        plug();
        const first = connected();
        await eventually(async () => expect(rig.broker.filters(BROKER)).not.toEqual([]));
        rig.broker.disconnect(BROKER);
        await first;
        expect(await picture(strange)).toBeUndefined();
        const listen = jest.spyOn(rig.topics, 'listen');
        await connected();
        expect(listen).toHaveBeenCalled();
      });

      it('goes on with the others when one cannot be stored', async () => {
        const first = await rig.addMqtt({ serverId: BROKER, discoveryId: 'plug' }, 'First');
        const second = await rig.addMqtt({ serverId: BROKER, discoveryId: 'plug' }, 'Second');
        plug();
        const store = rig.mqttDevices.setPicture.bind(rig.mqttDevices);
        jest.spyOn(rig.mqttDevices, 'setPicture').mockImplementation(async (id, given) => {
          if (id === first) throw new Error('refused');
          await store(id, given);
        });
        await rig.pictureLookup.lookUp(BROKER);
        expect([await picture(first), await picture(second)]).toEqual([undefined, recognised]);
      });
    });

    it('knows ESPHome by the short names it announces', async () => {
      announce('homeassistant/switch/esp/config', {
        uniq_id: 'esp',
        cmd_t: 'esp/set',
        dev: { ids: 'esp', name: 'Esp', mf: 'Espressif', sw: '2025.5.0 (config hash 0x1a2b3c4d)' },
      });
      expect((await discover())[0].definition?.picture).toEqual({ logo: 'esphome' });
      await rig.pictures.service.settled();
    });

    it('updates added devices with every search, also with a prefix of their own', async () => {
      const id = await rig.addMqtt({ serverId: BROKER, discoveryId: 'other' });
      announce('mine/sensor/other/config', {
        uniq_id: 'other',
        stat_t: 'a',
        dev: { ids: 'other', mf: 'Tasmota' },
      });
      await discover({ prefix: 'mine' });
      expect((await rig.mqttDevices.record(id))?.definition.picture).toEqual({ logo: 'tasmota' });
      await rig.pictures.service.settled();
    });
  });
});
