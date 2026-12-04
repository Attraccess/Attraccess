import { matterRequest } from '../matterApi';

/** The fabric readiness the backend reports to users who may commission (`GET /commissioning/readiness`). */
export type ReadinessAnswer = 'not_connected' | 'unreachable' | 'recovery_required' | 'no_fabric' | 'ready';

/** Needs `matter.devices.commission` only: a state, no fabric identifiers or secrets. */
export const getCommissioningReadiness = () =>
  matterRequest<{ state: ReadinessAnswer }>('GET', '/commissioning/readiness');
