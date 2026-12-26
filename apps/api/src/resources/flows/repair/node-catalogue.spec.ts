import { ResourceFlowNodeType } from '@attraccess/application-models';
import { deviceNodeKindOf, DEVICE_NODE_TYPES, type DeviceNodeKind } from '../../../devices/flow/device-node-kind';
import { DeviceFlowRig } from '../../../devices/testing/device-flow-rig.test-fixture';
import {
  DEVICE_NODE_CONFIGS,
  deviceNodeSettings,
  settingName,
} from '../../../devices/testing/device-node-settings.test-fixture';
import { FakeDeviceProvider } from '../../../devices/testing/fake-device-provider.test-fixture';
import { ResourceFlowsService } from '../resource-flows.service';
import { nodeCatalogue } from './node-catalogue';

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
    for (const config of DEVICE_NODE_CONFIGS[kind]) {
      for (const key of await deviceNodeSettings(rig, kind, config)) real.add(settingName(key));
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
