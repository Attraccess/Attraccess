import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { FlowVariableUpsertDto } from './flow-variable.dto';

// Same options as the global pipe in main.bootstrap.ts.
const pipe = new ValidationPipe({
  whitelist: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});
const validate = (body: object) => pipe.transform(body, { type: 'body', metatype: FlowVariableUpsertDto });

describe('FlowVariableUpsertDto', () => {
  it('refuses a body without a value, which the database could not store', async () => {
    await expect(validate({})).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([null, 0, false, '', [], {}, 'text'])('accepts the JSON value %j', async (value) => {
    await expect(validate({ value })).resolves.toEqual({ value });
  });
});
