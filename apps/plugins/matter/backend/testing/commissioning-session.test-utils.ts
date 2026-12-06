import type { CommissioningSession } from '@attraccess/matter-contract';
import { randomUUID } from 'node:crypto';

export const sidecarSession = (overrides: Partial<CommissioningSession> = {}): CommissioningSession => ({
  sessionId: randomUUID(),
  state: 'pending',
  step: null,
  nodeId: null,
  outcome: 'requested',
  failure: null,
  attestation: null,
  attestationOverrideAllowed: false,
  startedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  finishedAt: null,
  ...overrides,
});
