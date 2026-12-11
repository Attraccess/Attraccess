// Every attribute a profile writes must pass the sidecar's write guard (WRITE_DENIED_CLUSTERS is sidecar code). That
// the profiles stay inside the contract's PROFILE_CLUSTERS is the unit test shared/profiles/profile-attributes.spec.ts.
// Plain imports of both sides: no sidecar is started.
import { assertWritable } from '../../../matter-sidecar/src/commands/write-guard';
import { ATTRIBUTE, CLUSTER, PROFILE_CATALOGUE, type AttributeSource } from '../shared/profiles';

const idsOf = (source: AttributeSource) => {
  const attributes: Readonly<Record<string, number>> = ATTRIBUTE[source.cluster];
  return { clusterId: CLUSTER[source.cluster], attributeId: attributes[source.attribute] };
};

describe('the sidecar write guard and the profile catalogue', () => {
  it('let every attribute a profile writes through the write guard', () => {
    const writes = PROFILE_CATALOGUE.flatMap((profile) =>
      profile.commands.flatMap((command) => (command.kind === 'writeAttribute' ? [command.write] : [])),
    );
    expect(writes.length).toBeGreaterThan(0);
    for (const source of writes) expect(() => assertWritable(idsOf(source))).not.toThrow();
  });
});
