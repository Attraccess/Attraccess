import { describe, expect, it } from 'vitest';
import { emptyFabric, fabricStatus } from '../test-utils/fixtures';
import { readinessOfAnswer, readinessOfFabric } from './fabricReadiness';

describe('readinessOfFabric', () => {
  it.each([
    ['no status yet', null, 'unknown'],
    ['not connected', fabricStatus({ connected: false }), 'not_connected'],
    [
      'fabric unknown (no storage)',
      fabricStatus({
        storage: 'owned_elsewhere',
        fabric: { state: 'unknown', fabricId: null, rootCertFingerprint: null },
      }),
      'unreachable',
    ],
    ['no fabric', emptyFabric(), 'no_fabric'],
    ['initialized', fabricStatus(), 'ready'],
  ] as const)('%s', (_name, status, expected) => {
    expect(readinessOfFabric(status)).toBe(expected);
  });
});

describe('readinessOfAnswer', () => {
  it.each(['not_connected', 'unreachable', 'no_fabric', 'ready'] as const)('keeps %s', (state) => {
    expect(readinessOfAnswer({ state })).toBe(state);
  });

  it.each([null, undefined, {}, { state: 'initialized' }, { state: 3 }])('makes %j unknown', (answer) => {
    expect(readinessOfAnswer(answer)).toBe('unknown');
  });
});
