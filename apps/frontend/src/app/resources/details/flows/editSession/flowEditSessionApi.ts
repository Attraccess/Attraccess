import {
  cancelGlobalFlowTest,
  cancelResourceFlowTest,
  enterGlobalFlowEditSession,
  enterResourceFlowEditSession,
  getGlobalFlowEditSession,
  getResourceFlowEditSession,
  leaveGlobalFlowEditSession,
  leaveResourceFlowEditSession,
  renewGlobalFlowEditSession,
  renewResourceFlowEditSession,
  startGlobalFlowTest,
  startResourceFlowTest,
  UseGetGlobalFlowEditSessionKeyFn,
  UseGetResourceFlowEditSessionKeyFn,
  type FlowEditSessionDto,
  type StartFlowTestDto,
} from '@attraccess/react-query-client';
import type { FlowOwner } from '../flowOwner';

/** The query key of the edit-session status of a flow. */
export function flowEditSessionKey(owner: FlowOwner): unknown[] {
  return owner.kind === 'resource'
    ? UseGetResourceFlowEditSessionKeyFn({ path: { resourceId: owner.resourceId, flowId: owner.flowId } })
    : UseGetGlobalFlowEditSessionKeyFn({ path: { flowId: owner.flowId } });
}

export interface FlowEditSessionApi {
  status: () => Promise<FlowEditSessionDto>;
  /** Enters edit mode, or renews it. */
  enter: () => Promise<FlowEditSessionDto>;
  /** Renews this user's lease only; refused with `FLOW_NOT_IN_EDIT_MODE` once it was released or taken. */
  renew: () => Promise<FlowEditSessionDto>;
  /** `keepalive` lets the request outlive the page (unmount, pagehide). */
  leave: (options?: { keepalive?: boolean }) => Promise<FlowEditSessionDto>;
  startTest: (body: StartFlowTestDto) => Promise<FlowEditSessionDto>;
  cancelTest: () => Promise<FlowEditSessionDto>;
}

/** The edit-session calls of a resource flow or a global flow. Every call throws the API error when it fails. */
export function flowEditSessionApi(owner: FlowOwner): FlowEditSessionApi {
  if (owner.kind === 'resource') {
    const path = { resourceId: owner.resourceId, flowId: owner.flowId };
    return {
      status: () => getResourceFlowEditSession({ path, throwOnError: true }).then(({ data }) => data),
      enter: () => enterResourceFlowEditSession({ path, throwOnError: true }).then(({ data }) => data),
      renew: () => renewResourceFlowEditSession({ path, throwOnError: true }).then(({ data }) => data),
      leave: (options) =>
        leaveResourceFlowEditSession({ path, throwOnError: true, ...options }).then(({ data }) => data),
      startTest: (body) => startResourceFlowTest({ path, body, throwOnError: true }).then(({ data }) => data),
      cancelTest: () => cancelResourceFlowTest({ path, throwOnError: true }).then(({ data }) => data),
    };
  }
  const path = { flowId: owner.flowId };
  return {
    status: () => getGlobalFlowEditSession({ path, throwOnError: true }).then(({ data }) => data),
    enter: () => enterGlobalFlowEditSession({ path, throwOnError: true }).then(({ data }) => data),
    renew: () => renewGlobalFlowEditSession({ path, throwOnError: true }).then(({ data }) => data),
    leave: (options) => leaveGlobalFlowEditSession({ path, throwOnError: true, ...options }).then(({ data }) => data),
    startTest: (body) => startGlobalFlowTest({ path, body, throwOnError: true }).then(({ data }) => data),
    cancelTest: () => cancelGlobalFlowTest({ path, throwOnError: true }).then(({ data }) => data),
  };
}
