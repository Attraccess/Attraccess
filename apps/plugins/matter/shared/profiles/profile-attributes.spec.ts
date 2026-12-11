// The sidecar forwards, reads and writes only the attributes of the contract's PROFILE_CLUSTERS. Every cluster and
// attribute a profile (or the backend's one non-catalogue read) uses must be in that set, or its value would stay
// unknown. The contract is imported only here: runtime files of shared/ go into the frontend bundle, which has no alias
// for it.
import { isProfileAttribute, PROFILE_CLUSTERS } from '@attraccess/matter-contract';
import { COMMISSIONED_FABRICS } from '../../backend/devices/device-events.service';
import { ATTRIBUTE, CLUSTER, PROFILE_CATALOGUE, type AttributeSource, type ClusterName } from './index';

const name = (source: AttributeSource) => `${source.cluster}.${source.attribute}`;

const idsOf = (source: AttributeSource) => {
  const attributes: Readonly<Record<string, number>> = ATTRIBUTE[source.cluster];
  return { clusterId: CLUSTER[source.cluster], attributeId: attributes[source.attribute] };
};

type InSet = (clusterId: number, attributeId: number) => boolean;

/** The sources outside the contract set (or outside `inSet`), named `cluster.attribute`. */
const outsideSet = (sources: readonly AttributeSource[], inSet: InSet = isProfileAttribute) =>
  sources
    .filter((source) => {
      const { clusterId, attributeId } = idsOf(source);
      return !inSet(clusterId, attributeId);
    })
    .map(name);

const clustersOutsideSet = (clusters: readonly ClusterName[]) =>
  [...new Set(clusters)].filter((cluster) => !PROFILE_CLUSTERS.has(CLUSTER[cluster]));

describe('the profile catalogue against the contract profile attributes', () => {
  it('only needs clusters the contract set contains', () => {
    const clusters = PROFILE_CATALOGUE.flatMap((profile) => [...profile.clusters.required, ...profile.clusters.anyOf]);
    expect(clustersOutsideSet(clusters)).toEqual([]);
  });

  it('only reads attributes in the set, whether a value is required, expected or optional, or a constraint', () => {
    const sources = PROFILE_CATALOGUE.flatMap((profile) => profile.values.flatMap((value) => value.sources));
    expect(sources.length).toBeGreaterThan(0);
    expect(outsideSet(sources)).toEqual([]);
  });

  it('only writes attributes in the set', () => {
    const writes = PROFILE_CATALOGUE.flatMap((profile) =>
      profile.commands.flatMap((command) => (command.kind === 'writeAttribute' ? [command.write] : [])),
    );
    expect(writes.length).toBeGreaterThan(0);
    expect(outsideSet(writes)).toEqual([]);
  });

  it('only implies changes to attributes in the set', () => {
    const implied = PROFILE_CATALOGUE.flatMap((profile) =>
      profile.commands.flatMap((command) => (command.effect?.implies ? [command.effect.implies.source] : [])),
    );
    expect(implied.length).toBeGreaterThan(0);
    expect(outsideSet(implied)).toEqual([]);
  });

  it('keeps the backend CommissionedFabrics read in the set', () => {
    expect(isProfileAttribute(COMMISSIONED_FABRICS.clusterId, COMMISSIONED_FABRICS.attributeId)).toBe(true);
  });

  it('reports a source outside the set by name', () => {
    const humidity: AttributeSource = { cluster: 'relativeHumidityMeasurement', attribute: 'measuredValue' };
    const withoutHumidity: InSet = (clusterId, attributeId) =>
      clusterId !== CLUSTER.relativeHumidityMeasurement && isProfileAttribute(clusterId, attributeId);
    expect(outsideSet([humidity])).toEqual([]);
    expect(outsideSet([humidity], withoutHumidity)).toEqual(['relativeHumidityMeasurement.measuredValue']);
  });
});
