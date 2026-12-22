import type { FlowEditLeaseStore } from './flow-edit-lease.port';
import type { FlowEditSessionService } from './flow-edit-session.service';

/** Edit sessions for specs without edit mode: nobody edits a flow, so every save goes ahead. */
export function noFlowEditSessions(): FlowEditSessionService {
  return {
    assertMaySave: async () => undefined,
    endAfterSave: async () => undefined,
  } as unknown as FlowEditSessionService;
}

/** A lease store for specs without edit mode: no flow is paused and no test waits for a trigger. */
export function noFlowEditLeases(): FlowEditLeaseStore {
  return {
    read: async () => null,
    acquire: async () => null,
    renew: async () => null,
    release: async () => undefined,
    setTest: async () => false,
    claimTest: async () => false,
    finishTest: async () => undefined,
    armedTests: async () => [],
  };
}
