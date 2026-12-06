// A live endpoint as profile matching input. Node detail (`profiles[]`) and the endpoint state read (`capabilities[]`)
// both build it here, so the two always agree for the same endpoint.
import type { OperationResponse } from '@attraccess/matter-contract';
import type { MatchInput } from './matching';

type Endpoint = OperationResponse<'inventory.get'>['endpoints'][number];

export const deviceTypeIdsOf = (endpoint: Pick<Endpoint, 'deviceTypes'>): number[] =>
  endpoint.deviceTypes.map((type) => type.deviceTypeId);

export function matchInputOf(endpoint: Pick<Endpoint, 'deviceTypes' | 'clusters'>): MatchInput {
  return {
    clusters: endpoint.clusters.map(({ clusterId, role, featureMap, attributeIds, acceptedCommandIds }) => ({
      clusterId,
      role,
      featureMap,
      attributeIds,
      acceptedCommandIds,
    })),
    deviceTypeIds: deviceTypeIdsOf(endpoint),
  };
}
