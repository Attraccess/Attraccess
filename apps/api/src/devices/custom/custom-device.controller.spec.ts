import { ValidationPipe } from '@nestjs/common';
import { SaveCustomDeviceDto } from './dto/custom-device.dto';
import { DiscoverCustomDevicesDto } from './dto/discovery.dto';
import { TestCustomDeviceActionDto, TestCustomDeviceStateDto } from './dto/trial.dto';
import { CustomDeviceController } from './custom-device.controller';

describe('CustomDeviceController', () => {
  const USER = { user: { id: 7, authenticationMethod: 'session' } } as never;
  const ACTOR = { id: 7, authenticationMethod: 'session' };
  const answer = (name: string) => jest.fn().mockResolvedValue(name);
  const devices = {
    list: answer('list'),
    get: answer('get'),
    create: answer('create'),
    update: answer('update'),
    remove: answer('remove'),
  };
  const trials = {
    connection: answer('connection'),
    state: answer('state'),
    action: answer('action'),
    event: answer('event'),
  };
  const discovery = { discover: answer('discover') };
  const controller = new CustomDeviceController(devices as never, trials as never, discovery as never);
  const body = { name: 'Laser', definition: {} } as never;

  it('passes on who changed or tried something', async () => {
    await controller.createOne(body, USER);
    await controller.updateOne('id', body, USER);
    await controller.deleteOne('id', USER);
    await controller.testAction(body, USER);
    expect(devices.create).toHaveBeenCalledWith(body, ACTOR);
    expect(devices.update).toHaveBeenCalledWith('id', body, ACTOR);
    expect(devices.remove).toHaveBeenCalledWith('id', ACTOR);
    expect(trials.action).toHaveBeenCalledWith(body, ACTOR);
  });

  it('answers what the services answer', async () => {
    await expect(
      Promise.all([
        controller.getAll(),
        controller.getOneById('id'),
        controller.testConnection(body),
        controller.testState(body),
        controller.testEvent(body),
        controller.discover(body),
      ]),
    ).resolves.toEqual(['list', 'get', 'connection', 'state', 'event', 'discover']);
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
      [SaveCustomDeviceDto, { name: ' ', definition: {} }],
      [SaveCustomDeviceDto, { name: 'a', definition: 'x' }],
      [TestCustomDeviceStateDto, { definition: {}, stateKey: 'a', seconds: 121 }],
      [TestCustomDeviceActionDto, { definition: {}, actionKey: 'a', deviceId: 'no uuid' }],
      [DiscoverCustomDevicesDto, { serverId: 1, prefix: 'home/#' }],
      [DiscoverCustomDevicesDto, { serverId: 0 }],
      [DiscoverCustomDevicesDto, { serverId: 1, language: 'fr' }],
    ])('refuse what cannot be meant: %p %j', async (dto, value) => {
      await expect(checked(dto, value)).rejects.toMatchObject({ status: 400 });
    });
  });
});
