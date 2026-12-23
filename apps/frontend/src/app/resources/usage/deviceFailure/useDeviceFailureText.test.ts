import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useDeviceFailureText } from './useDeviceFailureText';
import en from './en.json';
import de from './de.json';

const error = (body: object) => ({ status: 503, body: { code: 'DEVICE_ACTION_FAILED', ...body } });
const describeError = () => renderHook(() => useDeviceFailureText()).result.current.describeError;

it.each([
  ['transport-dispatch', 'The device did not answer, so your session was not started.'],
  ['acknowledgement-timeout', 'The device did not confirm the command, so your session was not started.'],
  ['controller-rejection', 'The device refused the command, so your session was not started.'],
  ['node-failure', 'A step for the device failed, so your session was not started.'],
  ['a-kind-of-a-newer-server', 'A step for the device failed, so your session was not started.'],
])('says what the device did for %s', (failureKind, description) => {
  expect(describeError()(error({ failureKind }), 'start')).toEqual({ title: 'Session not started', description });
});

it('names the device and the reason, but never a bare reason code', () => {
  const failure = { failureKind: 'controller-rejection', deviceName: 'Saw plug' };
  expect(describeError()(error({ ...failure, reason: { code: 'x', en: 'Too hot', de: 'Zu heiß' } }), 'end')).toEqual({
    title: 'Session not ended',
    description: 'The device “Saw plug” refused the command, so the session is still running. Reason: Too hot',
  });
  expect(describeError()(error({ ...failure, reason: { code: 'secret_code' } }), 'end')?.description).not.toContain(
    'secret_code',
  );
});

it('does not talk about a session at a door', () => {
  const text = describeError()(error({ failureKind: 'transport-dispatch' }), 'door');
  expect(`${text?.title} ${text?.description}`).not.toMatch(/session/i);
});

it('leaves every other error to the caller', () => {
  expect(describeError()({ status: 503, body: { message: 'x' } }, 'start')).toBeNull();
  expect(describeError()(new Error('offline'), 'start')).toBeNull();
});

it('has the same texts in German', () => {
  const keys = (value: object, prefix = ''): string[] =>
    Object.entries(value).flatMap(([key, child]) =>
      typeof child === 'object' ? keys(child, `${prefix}${key}.`) : [`${prefix}${key}`],
    );
  expect(keys(de)).toEqual(keys(en));
});
