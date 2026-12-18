import type { ReadinessState, ReadinessView } from '../../../shared/fabric';
import { matterRequest } from '../matterApi';

/** The fabric readiness the backend reports to users who may commission (`GET /commissioning/readiness`). */
export type ReadinessAnswer = ReadinessState;

/** Needs `matter.devices.commission` only: a state and the storage state, no fabric identifiers or secrets. */
export const getCommissioningReadiness = (signal?: AbortSignal) =>
  matterRequest<ReadinessView>('GET', '/commissioning/readiness', undefined, { signal });
