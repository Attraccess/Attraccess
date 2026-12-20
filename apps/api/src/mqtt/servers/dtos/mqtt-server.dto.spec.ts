import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateMqttServerDto, TestMqttConnectionDto, UpdateMqttServerDto } from './mqtt-server.dto';

describe.each([
  { name: 'create', dto: CreateMqttServerDto, required: { name: 'Fixture', host: 'broker.invalid' } },
  { name: 'update', dto: UpdateMqttServerDto, required: {} },
  { name: 'test connection', dto: TestMqttConnectionDto, required: { host: 'broker.invalid' } },
])('$name port validation', ({ name, dto, required }) => {
  it.each([1, 1883, 8883, 65535])('accepts %s', async (port) => {
    expect(await validate(plainToInstance(dto, { ...required, port }))).toEqual([]);
  });

  it.each([0, -1, 65536, 99999, 1.5, NaN, '1883', true])('rejects %s', async (port) => {
    const errors = await validate(plainToInstance(dto, { ...required, port }));

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('port');
  });

  if (name !== 'update') {
    it('requires a port', async () => {
      const errors = await validate(plainToInstance(dto, required));
      expect(errors.map((error) => error.property)).toEqual(['port']);
    });
  }
});

describe('test connection DTO', () => {
  it('takes a saved server and the clear-password flag', async () => {
    const dto = plainToInstance(TestMqttConnectionDto, { host: 'b', port: 1883, serverId: 3, clearPassword: true });
    expect(await validate(dto)).toEqual([]);
    expect(dto).toMatchObject({ serverId: 3, clearPassword: true });
  });
});
