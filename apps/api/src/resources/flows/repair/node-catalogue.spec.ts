import { ResourceFlowNodeType } from '@attraccess/application-models';
import { deviceNodeKindOf, DEVICE_NODE_TYPES, type DeviceNodeKind } from '../../../devices/flow/device-node-kind';
import { ARGUMENT_PREFIX, FILTER_PREFIX } from '../../../devices/model/node-config';
import { DeviceFlowRig } from '../../../devices/testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider } from '../../../devices/testing/fake-device-provider.test-fixture';
import { ResourceFlowsService } from '../resource-flows.service';
import { nodeCatalogue } from './node-catalogue';

const device = { provider: 'fake', deviceId: 'plug' };
const main = { ...device, part: 'main' };
const pressed = { ...device, part: 'input:0', event: 'pressed' };

/** Together these show every setting a kind has, as the editor only offers what fits the rest. */
const CONFIGS: Record<DeviceNodeKind, object[]> = {
  changed: [
    { ...main, state: 'power', startWhen: 'any' },
    { ...main, state: 'power', startWhen: 'above' },
    { ...main, state: 'on', startWhen: 'becomes' },
  ],
  event: [pressed],
  health: [
    { ...device, startWhen: 'any' },
    { ...device, startWhen: 'becomes' },
    { provider: 'custom', deviceId: 'x', startWhen: 'any' },
  ],
  read: [{ ...main, state: 'power' }],
  wait: [
    { ...main, waitFor: 'state', state: 'power' },
    { ...main, waitFor: 'state', state: 'on' },
    { ...pressed, waitFor: 'event' },
  ],
  control: [{ ...device, parts: ['main'], action: 'dim' }],
};

const asCatalogued = (key: string) => {
  const prefix = [ARGUMENT_PREFIX, FILTER_PREFIX].find((candidate) => key.startsWith(candidate));
  return prefix ? `${prefix}<key>` : key;
};

describe('the node catalogue of the repair prompt', () => {
  const rig = new DeviceFlowRig();
  rig.offer('fake', new FakeDeviceProvider());
  afterAll(() => rig.stop());

  const catalogue = async (scope: 'resource' | 'global') => {
    const rules = new ResourceFlowsService({} as never, {} as never, rig.schemas);
    return nodeCatalogue(await rules.getNodeSchemas(), scope);
  };

  it.each(DEVICE_NODE_TYPES)('names the settings the editor knows for %s, and no others', async (type) => {
    const kind = deviceNodeKindOf(type) as DeviceNodeKind;
    const real = new Set<string>();
    for (const config of CONFIGS[kind]) {
      const { properties } = (await rig.schemas.schema(kind, config as Record<string, unknown>)) as {
        properties: Record<string, { readOnly?: boolean }>;
      };
      for (const [key, { readOnly }] of Object.entries(properties)) if (!readOnly) real.add(asCatalogued(key));
    }
    const entry = (await catalogue('resource')).find((node) => node.type === type);
    expect(Object.keys(entry?.settings as object).sort()).toEqual([...real].sort());
  });

  it('shows the schema of every other node, without the texts of the editor', async () => {
    const nodes = await catalogue('resource');
    const button = nodes.find(({ type }) => type === ResourceFlowNodeType.INPUT_BUTTON);
    expect(button?.settings).toMatchObject({ properties: { label: expect.any(Object) } });
    expect(JSON.stringify(nodes)).not.toContain('"translations"');
    expect((await catalogue('global')).some(({ type }) => type === ResourceFlowNodeType.INPUT_BUTTON)).toBe(false);
  });
});
