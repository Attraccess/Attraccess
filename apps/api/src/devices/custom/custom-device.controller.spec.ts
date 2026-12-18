import { ValidationPipe } from '@nestjs/common';
import { SaveCustomDeviceDto } from './dto/custom-device.dto';
import { DiscoverCustomDevicesDto } from './dto/discovery.dto';
import { TestCustomDeviceActionDto, TestCustomDeviceStateDto } from './dto/trial.dto';
import { HttpDeviceController } from './http-device.controller';
import { MqttDeviceController } from './mqtt-device.controller';

describe('the controllers of HTTP and MQTT devices', () => {
  const USER = { user: { id: 7, authenticationMethod: 'session' } } as never;
  const ACTOR = { id: 7, authenticationMethod: 'session' };
  const answer = (name: string) => jest.fn().mockResolvedValue(name);
  const devices = {
    list: answer('list'),
    get: answer('get'),
    create: answer('create'),
    update: answer('update'),
  };
  const trials = {
    connection: answer('connection'),
    state: answer('state'),
    action: answer('action'),
    event: answer('event'),
  };
  const discovery = { discover: answer('discover') };
  const http = new HttpDeviceController(devices as never, trials as never);
  const mqtt = new MqttDeviceController(devices as never, trials as never, discovery as never);
  const body = { name: 'Laser', definition: {} } as never;

  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['http', http],
    ['mqtt', mqtt],
  ] as const)('pass on who changed or tried something, and the kind of the %s device', async (kind, controller) => {
    await controller.createOne(body, USER);
    await controller.updateOne('id', body, USER);
    await controller.testAction(body, USER);
    expect(devices.create).toHaveBeenCalledWith(kind, body, ACTOR);
    expect(devices.update).toHaveBeenCalledWith(kind, 'id', body, ACTOR);
    // Deleting goes through the device pages, like for every provider (`DELETE /devices/:provider/:deviceId`).
    expect(controller).not.toHaveProperty('deleteOne');
    expect(trials.action).toHaveBeenCalledWith(kind, body, ACTOR);
  });

  it.each([
    ['http', http],
    ['mqtt', mqtt],
  ] as const)('answer what the services answer for %s devices', async (kind, controller) => {
    await expect(
      Promise.all([
        controller.getAll(),
        controller.getOneById('id'),
        controller.testConnection(body),
        controller.testState(body),
      ]),
    ).resolves.toEqual(['list', 'get', 'connection', 'state']);
    expect(devices.list).toHaveBeenCalledWith(kind);
    expect(devices.get).toHaveBeenCalledWith(kind, 'id');
  });

  it('has events and discovery for MQTT devices only', async () => {
    expect(http).not.toHaveProperty('testEvent');
    expect(http).not.toHaveProperty('discover');
    await expect(Promise.all([mqtt.testEvent(body), mqtt.discover(body)])).resolves.toEqual(['event', 'discover']);
    expect(trials.event).toHaveBeenCalledWith('mqtt', body);
  });

  describe('requests', () => {
    const pipe = new ValidationPipe({ transform: true, whitelist: true });
    const checked = (metatype: new () => object, value: object) => pipe.transform(value, { type: 'body', metatype });

    it('keep the definition as it was sent', async () => {
      const definition = { connections: [{ id: 'a', more: [1] }] };
      await expect(checked(SaveCustomDeviceDto, { name: ' Laser ', definition })).resolves.toEqual({
        name: 'Laser',
        definition,
      });
    });

    it.each([
      [SaveCustomDeviceDto, { definition: {} }],
      [SaveCustomDeviceDto, { name: 'a', definition: 'x' }],
      [TestCustomDeviceStateDto, { definition: {}, stateKey: 'a', seconds: 121 }],
      [TestCustomDeviceActionDto, { definition: {}, actionKey: 'a', deviceId: 'no uuid' }],
      [DiscoverCustomDevicesDto, { prefix: 'home/#' }],
      [DiscoverCustomDevicesDto, { prefix: '' }],
      [DiscoverCustomDevicesDto, { language: 'fr' }],
    ])('refuse what cannot be meant: %p %j', async (dto, value) => {
      await expect(checked(dto, value)).rejects.toMatchObject({ status: 400 });
    });
  });
});
