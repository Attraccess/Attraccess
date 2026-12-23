import { ApiError } from '@attraccess/react-query-client';
import { NETWORK_RESTRICTED_ERROR_CODE } from '@attraccess/application-models';
import { expect, it } from 'vitest';
import { deviceErrorText } from './deviceErrorText';

const answer = (status: number, body: object) =>
  new ApiError({} as never, { status, body, url: '', ok: false, statusText: '' } as never, 'Refused');

it('says that the user may not do it for a 403, and what the server says otherwise', () => {
  expect(deviceErrorText(answer(403, { message: 'Forbidden resource' }), 'Not for you')).toBe('Not for you');
  expect(deviceErrorText(answer(500, { message: 'Broken' }), 'Not for you')).toBe('Broken');
  expect(deviceErrorText(new Error('offline'), 'Not for you')).toBe('offline');
});

it('keeps the own message of a restricted network', () => {
  const restricted = answer(403, { code: NETWORK_RESTRICTED_ERROR_CODE, message: 'Not from this network' });
  expect(deviceErrorText(restricted, 'Not for you')).toBe('Not from this network');
});

it('tells a refusal that brings its text in the language of the user', () => {
  const refused = answer(400, {
    code: 'DEVICE_ACTION_ARGUMENT_INVALID',
    message: '"Level" is missing.',
    text: { en: '"Level" is missing.', de: '"Level" fehlt.' },
  });
  expect(deviceErrorText(refused, 'Not for you', 'de')).toBe('"Level" fehlt.');
  expect(deviceErrorText(refused, 'Not for you')).toBe('"Level" is missing.');
});
