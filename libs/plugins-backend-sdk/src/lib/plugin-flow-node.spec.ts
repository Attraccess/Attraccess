import type { PluginFlowExecutionNodeDefinition, PluginFlowNodeConfigSchema } from './plugin-flow-node';

// ts-jest type-checks this file: the assertions below are mostly about what compiles.
describe('plugin flow node config schema', () => {
  it('types the editor keys of a field', () => {
    const node: PluginFlowExecutionNodeDefinition = {
      type: 'plugin.demo.notify',
      label: 'Notify',
      description: 'Sends a message to the display of the machine.',
      inputs: ['input'],
      outputs: ['output'],
      configSchema: {
        type: 'object',
        properties: {
          message: {
            type: 'string',
            title: 'Message',
            description: 'Shown on the display while the machine is in use.',
            allowsTemplate: true,
            translations: { de: { title: 'Nachricht', description: 'Wird angezeigt, solange die Maschine läuft.' } },
          },
          retries: { type: 'integer', title: 'Retries', default: 3, advanced: true },
          level: { type: 'number', title: 'Level', overrideWithInput: 'level' },
        },
        preview: [{ label: 'Message', value: 'Not set' }],
      },
      execute: async (_node, input) => ({ payload: input }),
    };
    const message = node.configSchema?.properties?.message;
    expect(message).toMatchObject({ allowsTemplate: true, description: expect.any(String) });
    expect(node.configSchema?.properties?.retries?.advanced).toBe(true);
    expect(node.configSchema?.properties?.level?.overrideWithInput).toBe('level');
  });

  it('rejects mistyped editor keys', () => {
    const schema: PluginFlowNodeConfigSchema = {
      // @ts-expect-error advanced is a boolean
      properties: { retries: { type: 'integer', advanced: 'yes' } },
    };
    expect(schema.properties).toBeDefined();
  });

  it('still accepts a plain record, as plugins written before the typed keys pass', () => {
    const legacy: Record<string, unknown> = { type: 'object', properties: {} };
    const schema: PluginFlowNodeConfigSchema = legacy;
    expect(schema).toBe(legacy);
  });
});
