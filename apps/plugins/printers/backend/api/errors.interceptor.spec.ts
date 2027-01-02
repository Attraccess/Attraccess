import { HttpException, NotFoundException, type ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { PrinterFailure } from '../control/failure';
import { refusalFailure } from '../control/refusal';
import { PrinterError } from '../drivers/contract';
import { connectionError, PrinterInputError } from '../printers/input-error';
import { PrinterErrorsInterceptor } from './errors.interceptor';

const answer = async (error: unknown): Promise<unknown> => {
  const stream = new PrinterErrorsInterceptor().intercept({} as ExecutionContext, {
    handle: () => throwError(() => error),
  });
  return lastValueFrom(stream).catch((failure: unknown) => failure);
};
const body = async (error: unknown) => {
  const failure = (await answer(error)) as HttpException;
  return { status: failure.getStatus(), ...(failure.getResponse() as object) };
};

describe('refusals as HTTP answers', () => {
  it('names the code, the status and the text in both languages', async () => {
    await expect(body(new PrinterFailure('file_too_large', { max: 20 }))).resolves.toEqual({
      status: 413,
      code: 'file_too_large',
      message: 'The file is too large. At most 20 MB are allowed.',
      text: {
        en: 'The file is too large. At most 20 MB are allowed.',
        de: 'Die Datei ist zu groß. Erlaubt sind höchstens 20 MB.',
      },
    });
  });

  it('names the page of the maker that explains a refusal', async () => {
    const help = { en: 'https://wiki.example/en', de: 'https://wiki.example/de' };
    const failure = refusalFailure({ outcome: 'rejected', refusal: { code: '0500-4003', text: null, url: help } });
    await expect(body(failure)).resolves.toMatchObject({ help });
  });

  it.each([
    ['host', 400, 'invalid'],
    ['missing', 404, 'missing'],
    ['added_already', 409, 'duplicate'],
    ['machine_taken', 409, 'assigned'],
    ['machine_missing', 400, 'resource_missing'],
  ] as const)('answers the wrong input %s with %d', async (key, status, code) => {
    await expect(body(new PrinterInputError(key))).resolves.toMatchObject({ status, code, text: expect.anything() });
  });

  it('says why a printer was not added', async () => {
    const test = { result: 'auth_failed' as const, serial: null, name: null, model: null };
    await expect(body(connectionError('not_added', test))).resolves.toMatchObject({
      status: 422,
      result: 'auth_failed',
    });
  });

  it('does not repeat what a printer said', async () => {
    const failure = await body(new PrinterError('rejected', 'password=secret'));
    expect(failure).toMatchObject({ status: 502, code: 'rejected' });
    expect(JSON.stringify(failure)).not.toContain('secret');
  });

  it('leaves other errors and answers alone', async () => {
    const missing = new NotFoundException();
    await expect(answer(missing)).resolves.toBe(missing);
    const stream = new PrinterErrorsInterceptor().intercept({} as ExecutionContext, { handle: () => of('fine') });
    await expect(lastValueFrom(stream)).resolves.toBe('fine');
  });
});
