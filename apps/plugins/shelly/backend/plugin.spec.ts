import type { PluginContext, PluginFlowExecutionNodeDefinition } from '@attraccess/plugins-backend-sdk';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import plugin from './plugin';
import { ShellyFlowControlService } from './flow/control.service';
import { ShellyResourceDevicesController } from './resources/controller';
import { HostModule } from './testing/host-module.test-utils';

const read = (name: string) => JSON.parse(readFileSync(join(__dirname, '..', name), 'utf8'));

function fakeContext(): PluginContext {
  return {
    logger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn(), log: jest.fn() },
    storage: { open: jest.fn() },
    secrets: { encrypt: (text: string) => `enc(${text})`, decrypt: (text: string) => text.slice(4, -1) },
  } as unknown as PluginContext;
}

function controlNode(context: PluginContext): PluginFlowExecutionNodeDefinition {
  const nodes = typeof plugin.flowNodes === 'function' ? plugin.flowNodes(context) : plugin.flowNodes;
  return nodes?.[0] as PluginFlowExecutionNodeDefinition;
}

describe('shelly plugin backend', () => {
  it('contributes the Shelly flow nodes', () => {
    const nodes = typeof plugin.flowNodes === 'function' ? plugin.flowNodes(fakeContext()) : plugin.flowNodes;
    expect(nodes?.map((definition) => definition.type)).toEqual([
      'plugin.shelly.control',
      'plugin.shelly.state-changed',
      'plugin.shelly.read-state',
    ]);
    expect(nodes?.map((definition) => definition.flowScopes)).toEqual(Array(3).fill(['resource', 'global']));
  });

  it('compiles with the host module that backs @ResourceVisible', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [HostModule, plugin.register(fakeContext())],
    }).compile();
    expect(moduleRef.get(ShellyResourceDevicesController)).toBeInstanceOf(ShellyResourceDevicesController);
    await moduleRef.close();
  });

  it('reaches the flow services only while the module is built', async () => {
    const context = fakeContext();
    const node = controlNode(context);
    const notReady = 'The Shelly flow services are not initialized.';
    expect(() => node.getFailureBehavior?.({})).toThrow(notReady);

    const moduleRef = await Test.createTestingModule({ imports: [HostModule, plugin.register(context)] }).compile();
    expect(moduleRef.get(ShellyFlowControlService)).toBeInstanceOf(ShellyFlowControlService);
    expect(node.getFailureBehavior?.({ failureBehavior: 'failure-output' })).toBe('failure-output');

    await moduleRef.close();
    expect(() => node.getFailureBehavior?.({})).toThrow(notReady);
  });

  it('declares TRIGGER_FLOWS in package.json and plugin.json', () => {
    expect(read('package.json').attraccess.permissions).toContain('TRIGGER_FLOWS');
    expect(read('plugin.json').permissions).toContain('TRIGGER_FLOWS');
  });
});
