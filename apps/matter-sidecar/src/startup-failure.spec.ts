import { ConfigError } from './config';
import { isOperational, startupFailure } from './startup-failure';

const withCode = (message: string, code: string) => Object.assign(new Error(message), { code });

describe('startupFailure', () => {
  it('describes other failures without a hint', () => {
    expect(startupFailure(new Error('boom'))).toBe(
      'could not start (boom). Only the sidecar stopped; Attraccess is unaffected.',
    );
    expect(startupFailure('nope')).toMatch(/could not start \(unknown error\)/);
  });
});

describe('isOperational', () => {
  it('treats configuration and system errors as operational, anything else as unexpected', () => {
    expect(isOperational(new ConfigError([]))).toBe(true);
    expect(isOperational(withCode('x', 'EACCES'))).toBe(true);
    expect(isOperational(new Error('bug'))).toBe(false);
    expect(isOperational('text')).toBe(false);
  });
});
