import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { controlNode, flowNode, hostDataWithFlows, readNode } from '../persistence.test-utils';
import manifest from '../../plugin.json';
import { findWagoFlowNodes, toWagoFlowNode } from './flow-nodes';

describe('device nodes that use a WAGO controller', () => {
  it('may be looked up: the host guards that with a permission', () => {
    expect(manifest.permissions).toContain('TRIGGER_FLOWS');
  });

  it.each([
    { name: 'the selected parts', data: { parts: ['a', 'b', 'a'] }, channelIds: ['a', 'b'] },
    { name: 'a single part', data: { part: 'a' }, channelIds: ['a'] },
    { name: 'the part when no parts are selected', data: { parts: [], part: 'a' }, channelIds: ['a'] },
    { name: 'no channel yet', data: {}, channelIds: [''] },
    { name: 'unusable parts', data: { parts: ['', 7] }, channelIds: [''] },
  ])('reads $name of a control node', ({ data, channelIds }) => {
    const node = flowNode({ id: 'n', data: { provider: 'wago', deviceId: '4', action: 'set', ...data } });
    expect(toWagoFlowNode(node)).toMatchObject({ controllerId: 4, channelIds, control: true, action: 'set' });
  });

  it('reads the part of a node that does not control, and none for one about the controller itself', () => {
    expect(toWagoFlowNode(readNode('n', { part: 'a' }))).toMatchObject({ channelIds: ['a'], control: false });
    const health = { ...readNode('n', { part: 'a' }), type: 'input.device.health-changed' };
    expect(toWagoFlowNode(health)).toMatchObject({ channelIds: [], control: false });
  });

  it('asks the host for the nodes of this plugin, or of one controller', async () => {
    const findNodes = jest.fn().mockResolvedValue([controlNode('n', { controllerId: 7, parts: ['a'] })]);
    const context = { hostData: hostDataWithFlows(findNodes) } as unknown as PluginContext;
    await expect(findWagoFlowNodes(context)).resolves.toMatchObject([{ controllerId: 7, channelIds: ['a'] }]);
    await findWagoFlowNodes(context, { controllerId: 7, limit: 5 });
    const { calls } = findNodes.mock;
    expect(calls).toContainEqual([{ type: 'output.device.control', dataEquals: { provider: 'wago' } }]);
    expect(calls).toContainEqual([
      { type: 'processing.device.wait', dataEquals: { provider: 'wago', deviceId: '7' }, limit: 5 },
    ]);
    // By type, so the host never reads the nodes of every flow.
    expect(calls.every(([query]) => /\.device\./.test(query.type))).toBe(true);
  });
});
