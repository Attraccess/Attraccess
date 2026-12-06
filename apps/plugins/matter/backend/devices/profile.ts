// The state keys of attributes: `<cluster>.<attribute>`. The profiles themselves are the standard profile catalogue
// (`shared/profiles`, matched in `backend/profiles`).
import { ATTRIBUTE, CLUSTER, type ClusterName } from '../../shared/profiles';

const CAPABILITY_BY_CLUSTER = new Map<number, ClusterName>(
  (Object.entries(CLUSTER) as [ClusterName, number][]).map(([key, id]) => [id, key]),
);

/** Attribute names per capability, by attribute ID. Other attributes get `attr<id>`. */
const ATTRIBUTE_NAMES = new Map<ClusterName, Map<number, string>>(
  (Object.entries(ATTRIBUTE) as [ClusterName, Record<string, number>][]).map(([capability, attributes]) => [
    capability,
    new Map(Object.entries(attributes).map(([name, id]) => [id, name])),
  ]),
);

/** `<capability>.<attribute>` for a cluster and attribute, or null when the cluster maps to no capability. */
export function stateKeyFor(clusterId: number, attributeId: number): string | null {
  const capability = CAPABILITY_BY_CLUSTER.get(clusterId);
  if (!capability) return null;
  return `${capability}.${ATTRIBUTE_NAMES.get(capability)?.get(attributeId) ?? `attr${attributeId}`}`;
}
