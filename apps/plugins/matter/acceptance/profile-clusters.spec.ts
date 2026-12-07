// The sidecar forwards only the attributes of its hand-written profile cluster list. Every attribute a profile of the
// manifest reads must be on it, or that value would never be reported; and every attribute a profile writes must pass
// the sidecar's write guard. Plain imports of both sides: no sidecar is started.
import { isProfileAttribute, PROFILE_CLUSTERS } from '../../../matter-sidecar/src/subscriptions/profile';
import { assertWritable } from '../../../matter-sidecar/src/commands/write-guard';
import { ATTRIBUTE, CLUSTER, PROFILE_CATALOGUE, type AttributeSource } from '../shared/profiles';

const idsOf = (source: AttributeSource) => {
  const attributes: Readonly<Record<string, number>> = ATTRIBUTE[source.cluster];
  return { clusterId: CLUSTER[source.cluster], attributeId: attributes[source.attribute] };
};

const name = (source: AttributeSource) => `${source.cluster}.${source.attribute}`;

describe('the profile clusters the sidecar forwards', () => {
  it('forward every cluster a profile needs', () => {
    const missing = PROFILE_CATALOGUE.flatMap((profile) =>
      [...profile.clusters.required, ...profile.clusters.anyOf].filter(
        (cluster) => !PROFILE_CLUSTERS.has(CLUSTER[cluster]),
      ),
    );
    expect(missing).toEqual([]);
  });

  it('forward every attribute a profile reads', () => {
    const sources = PROFILE_CATALOGUE.flatMap((profile) => profile.values.flatMap((value) => value.sources));
    const missing = sources.filter((source) => {
      const { clusterId, attributeId } = idsOf(source);
      return !isProfileAttribute(clusterId, attributeId);
    });
    expect(missing.map(name)).toEqual([]);
  });

  it('let every attribute a profile writes through the write guard', () => {
    const writes = PROFILE_CATALOGUE.flatMap((profile) =>
      profile.commands.flatMap((command) => (command.kind === 'writeAttribute' ? [command.write] : [])),
    );
    expect(writes.length).toBeGreaterThan(0);
    for (const source of writes) expect(() => assertWritable(idsOf(source))).not.toThrow();
  });
});
