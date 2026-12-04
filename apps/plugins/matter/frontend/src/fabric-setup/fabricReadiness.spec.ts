import { describe, expect, it } from 'vitest';
import type { FabricBackupStatus } from '../fabric-backup/api';
import { readinessOfAnswer, readinessOfFabric } from './fabricReadiness';

const noFacts = { fabricId: null, rootCertFingerprint: null, fabricGeneration: null, storageInstanceId: null };
const base: FabricBackupStatus = {
  sidecar: { reachable: true, state: 'uninitialized', reason: null, ...noFacts },
  recorded: null,
  recovery: { required: false, mismatch: null },
  recoveryKey: { present: false, keyId: null, createdAt: null, acknowledged: false },
  backups: { lastSuccessfulAt: null, lastAttempt: null, nextScheduledAt: null, retention: 7, stored: [] },
  actions: { canCreateFabric: true, canBackup: false, canRestore: true, canAcceptSidecar: false, canStartNew: false },
};
const unreachable: FabricBackupStatus = { ...base, sidecar: { ...base.sidecar, reachable: false, state: 'unknown' } };
const inRecovery: FabricBackupStatus = { ...unreachable, recovery: { required: true, mismatch: 'fabric_changed' } };

describe('readinessOfFabric', () => {
  it.each([
    ['no status yet', null, true, 'unknown'],
    ['connection not known yet', base, null, 'unknown'],
    ['not connected, before recovery', inRecovery, false, 'not_connected'],
    ['recovery, before unreachable', inRecovery, true, 'recovery_required'],
    ['fabric.get failed', unreachable, true, 'unreachable'],
    ['empty sidecar the backend lets create on', base, true, 'no_fabric'],
    [
      'empty sidecar the backend will not create on',
      { ...base, actions: { ...base.actions, canCreateFabric: false } },
      true,
      'recovery_required',
    ],
    [
      'sidecar in recovery',
      { ...base, sidecar: { ...base.sidecar, state: 'recovery_required' } },
      true,
      'recovery_required',
    ],
    ['initialized', { ...base, sidecar: { ...base.sidecar, state: 'initialized' } }, true, 'ready'],
  ] as const)('%s', (_name, status, connected, expected) => {
    expect(readinessOfFabric(status, connected)).toBe(expected);
  });
});

describe('readinessOfAnswer', () => {
  it.each(['not_connected', 'unreachable', 'recovery_required', 'no_fabric', 'ready'] as const)('keeps %s', (state) => {
    expect(readinessOfAnswer({ state })).toBe(state);
  });

  it.each([null, undefined, {}, { state: 'initialized' }, { state: 3 }])('makes %j unknown', (answer) => {
    expect(readinessOfAnswer(answer)).toBe('unknown');
  });
});
