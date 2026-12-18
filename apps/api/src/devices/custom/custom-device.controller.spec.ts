import { ValidationPipe } from '@nestjs/common';
import { SaveHttpDeviceDto } from './dto/http-device.dto';
import { DiscoverMqttDevicesDto } from './dto/discovery.dto';
import { SaveMqttDeviceDto } from './dto/mqtt-device.dto';
import { TestMqttDeviceEventDto, TestMqttDeviceStateDto } from './dto/mqtt-trial.dto';
import { TestHttpDeviceConnectionDto, TestHttpDeviceStateDto } from './dto/http-trial.dto';
import { TestCustomDeviceActionDto } from './dto/trial.dto';
import { HttpDeviceController } from './http-device.controller';
import { MqttDeviceController } from './mqtt-device.controller';

describe('the controllers of HTTP and MQTT devices', () => {
  const USER = { user: { id: 7, authenticationMethod: 'session' } } as never;
  const ACTOR = { id: 7, authenticationMethod: 'session' };
  const answer = (name: string) => jest.fn().mockResolvedValue(name);
  const services = () => ({
    devices: { list: answer('list'), get: answer('get'), create: answer('create'), update: answer('update') },
    trials: {
      connection: answer('connection'),
      state: answer('state'),
      action: answer('action'),
      event: answer('event'),
    },
  });
  const [httpServices, mqttServices] = [services(), services()];
  const discovery = { discover: answer('discover') };
  const http = new HttpDeviceController(httpServices.devices as never, httpServices.trials as never);
  const mqtt = new MqttDeviceController(
    mqttServices.devices as never,
    mqttServices.trials as never,
    discovery as never,
  );
  const body = { name: 'Laser', definition: { type: 'plug' } } as never;

  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['http', http, httpServices],
    ['mqtt', mqtt, mqttServices],
  ] as const)(
    'pass on who changed or tried something for %s devices',
    async (_kind, controller, { devices, trials }) => {
      await controller.createOne(body, USER);
      await controller.updateOne('id', body, USER);
      await controller.testAction(body, USER);
      expect(devices.create).toHaveBeenCalledWith('Laser', { type: 'plug' }, ACTOR);
      expect(devices.update).toHaveBeenCalledWith('id', 'Laser', { type: 'plug' }, ACTOR);
      // Deleting goes through the device pages, like for every provider (`DELETE /devices/:provider/:deviceId`).
      expect(controller).not.toHaveProperty('deleteOne');
      expect(trials.action).toHaveBeenCalledWith(body, ACTOR);
    },
  );

  it.each([
    ['http', http, httpServices],
    ['mqtt', mqtt, mqttServices],
  ] as const)('answer what the services answer for %s devices', async (_kind, controller, { devices }) => {
    await expect(
      Promise.all([
        controller.getAll(),
        controller.getOneById('id'),
        controller.testConnection(body),
        controller.testState(body),
      ]),
    ).resolves.toEqual(['list', 'get', 'connection', 'state']);
    expect(devices.list).toHaveBeenCalledWith();
    expect(devices.get).toHaveBeenCalledWith('id');
  });

  it('keeps the two kinds apart: each controller uses the services of its own kind', async () => {
    await http.getAll();
    expect(httpServices.devices.list).toHaveBeenCalledTimes(1);
    expect(mqttServices.devices.list).not.toHaveBeenCalled();
  });

  it('has events and discovery for MQTT devices only', async () => {
    expect(http).not.toHaveProperty('testEvent');
    expect(http).not.toHaveProperty('discover');
    await expect(Promise.all([mqtt.testEvent(body), mqtt.discover(body)])).resolves.toEqual(['event', 'discover']);
    expect(mqttServices.trials.event).toHaveBeenCalledWith(body);
  });

  describe('requests', () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true });
    const checked = (metatype: new () => object, value: object) => pipe.transform(value, { type: 'body', metatype });

    it.each([[SaveHttpDeviceDto], [SaveMqttDeviceDto]])('keep the definition as it was sent', async (dto) => {
      const definition = { connections: [{ id: 'a', more: [1] }] };
      await expect(checked(dto, { name: ' Laser ', definition })).resolves.toEqual({ name: 'Laser', definition });
    });

    it.each([
      [SaveHttpDeviceDto, { definition: {} }],
      [SaveHttpDeviceDto, { name: 'a', definition: 'x' }],
      [SaveMqttDeviceDto, { definition: {} }],
      [SaveMqttDeviceDto, { name: 'a', definition: 'x' }],
      [TestHttpDeviceStateDto, { definition: {} }],
      [TestHttpDeviceConnectionDto, { definition: {} }],
      [TestMqttDeviceStateDto, { definition: {}, stateKey: 'a', seconds: 121 }],
      [TestMqttDeviceEventDto, { definition: {}, eventKey: 'a', seconds: 0 }],
      [TestCustomDeviceActionDto, { definition: {}, actionKey: 'a', deviceId: 'no uuid' }],
      [DiscoverMqttDevicesDto, { prefix: 'home/#' }],
      [DiscoverMqttDevicesDto, { prefix: '' }],
      [DiscoverMqttDevicesDto, { language: 'fr' }],
    ])('refuse what cannot be meant: %p %j', async (dto, value) => {
      await expect(checked(dto, value)).rejects.toMatchObject({ status: 400 });
    });
  });
});
