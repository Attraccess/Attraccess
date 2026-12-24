import 'reflect-metadata';
import { ValidationPipe, type Type } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { MQTT_SERVER_LIMITS } from './mqtt-server-text-checks';
import { CreateMqttServerDto, TestMqttConnectionDto, UpdateMqttServerDto } from './mqtt-server.dto';

class Refused extends Error {
  constructor(readonly errors: ValidationError[]) {
    super('validation failed');
  }
}

/** The options of the global pipe in main.bootstrap.ts; only the thrown error differs, so the spec can read it. */
const pipe = new ValidationPipe({
  whitelist: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
  exceptionFactory: (errors) => new Refused(errors),
});

/** The properties the API refuses in a body; empty when it is accepted. */
async function refused(dto: Type<unknown>, body: Record<string, unknown>): Promise<string[]> {
  try {
    await pipe.transform(body, { type: 'body', metatype: dto });
    return [];
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return error.errors.map((entry) => entry.property);
  }
}

async function accepted<T>(dto: Type<T>, body: Record<string, unknown>): Promise<T> {
  return (await pipe.transform(body, { type: 'body', metatype: dto })) as T;
}

const DTOS = [
  { name: 'create', dto: CreateMqttServerDto, required: { name: 'Fixture', host: 'broker.invalid' } },
  { name: 'update', dto: UpdateMqttServerDto, required: {} },
  { name: 'test connection', dto: TestMqttConnectionDto, required: { host: 'broker.invalid' } },
];

describe.each(DTOS)('$name port validation', ({ name, dto, required }) => {
  it.each([1, 1883, 8883, 65535])('accepts %s', async (port) => {
    expect(await refused(dto, { ...required, port })).toEqual([]);
  });

  // A form posts numbers as JSON, but a query-string style client sends text: the pipe converts it, as in production.
  it.each([
    ['1883', 1883],
    [true, 1],
  ])('converts %p to %p before checking it', async (port, converted) => {
    expect(await accepted(dto, { ...required, port })).toMatchObject({ port: converted });
  });

  it.each([0, -1, 65536, 99999, 1.5, NaN, '0', '65536', '1.5', 'abc'])('rejects %p', async (port) => {
    expect(await refused(dto, { ...required, port })).toEqual(['port']);
  });

  if (name !== 'update') {
    it('requires a port', async () => {
      expect(await refused(dto, required)).toEqual(['port']);
    });
  }
});

describe.each(DTOS)('$name text validation', ({ name, dto, required }) => {
  const valid = { ...required, port: 1883 };

  it.each(['username', 'password', 'clientId'])('refuses control characters in %s', async (field) => {
    for (const value of ['a\r\nFLUSHALL', 'a\nb', 'tab\there', 'nul\u0000', 'del\u007f']) {
      expect(await refused(dto, { ...valid, [field]: value })).toEqual([field]);
    }
    expect(await refused(dto, { ...valid, [field]: 'ordinary välue with spaces & symbols!' })).toEqual([]);
  });

  it.each(Object.entries(MQTT_SERVER_LIMITS).filter(([field]) => name !== 'test connection' || field !== 'name'))(
    'limits %s to %s characters',
    async (field, limit) => {
      expect(await refused(dto, { ...valid, [field]: 'a'.repeat(limit) })).toEqual([]);
      expect(await refused(dto, { ...valid, [field]: 'a'.repeat(limit + 1) })).toEqual([field]);
    },
  );

  it.each(name === 'test connection' ? ['host'] : ['name', 'host'])('refuses a blank %s', async (field) => {
    expect(await refused(dto, { ...valid, [field]: '   ' })).toEqual([field]);
  });
});

describe('test connection DTO', () => {
  it('takes a saved server and the clear-password flag', async () => {
    const dto = await accepted(TestMqttConnectionDto, { host: 'b', port: 1883, serverId: 3, clearPassword: true });
    expect(dto).toMatchObject({ serverId: 3, clearPassword: true });
  });

  it.each([0, -1, 2_147_483_648, 1e20, 1.5])('refuses the server id %p before it reaches the database', async (id) => {
    expect(await refused(TestMqttConnectionDto, { host: 'b', port: 1883, serverId: id })).toEqual(['serverId']);
  });

  it('accepts the largest server id the database holds', async () => {
    expect(await refused(TestMqttConnectionDto, { host: 'b', port: 1883, serverId: 2_147_483_647 })).toEqual([]);
  });

  it('drops what it does not know, such as a name', async () => {
    expect(await accepted(TestMqttConnectionDto, { host: 'b', port: 1883, name: 'x' })).not.toHaveProperty('name');
  });
});
