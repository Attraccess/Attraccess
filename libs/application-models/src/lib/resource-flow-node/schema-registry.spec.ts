import { ResourceFlowNodeType } from '../node-type';
import { getExternalEffectFailureBehavior, getNodeDataSchema } from './schema-registry';

describe('node data schema registry', () => {
  it('has a schema for every core node type', () => {
    for (const type of Object.values(ResourceFlowNodeType)) {
      expect(getNodeDataSchema(type)).toBeDefined();
    }
  });

  it('rejects unknown node types', () => {
    expect(() => getNodeDataSchema('plugin.x.y' as ResourceFlowNodeType)).toThrow('Unknown node type');
  });

  describe('getExternalEffectFailureBehavior', () => {
    const END_SESSION = ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION;

    it.each([null, 'x', {}])('leaves an end-session node without the setting (%p) without a policy', (data) => {
      expect(getExternalEffectFailureBehavior(END_SESSION, data)).toBeUndefined();
    });

    it('reads the behavior of nodes with an external effect', () => {
      const data = { failureBehavior: 'failure-output' };
      expect(getExternalEffectFailureBehavior(END_SESSION, data)).toBe('failure-output');
      expect(getExternalEffectFailureBehavior(ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL, data)).toBe('failure-output');
    });

    it('is undefined for invalid data and for nodes without an external effect policy', () => {
      expect(getExternalEffectFailureBehavior(END_SESSION, { failureBehavior: 'bogus' })).toBeUndefined();
      expect(
        getExternalEffectFailureBehavior(ResourceFlowNodeType.PROCESSING_WAIT, { failureBehavior: 'fail-flow' }),
      ).toBeUndefined();
    });

    it.each([
      ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE,
      ResourceFlowNodeType.PROCESSING_DEVICE_WAIT,
      ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
    ])('fails the flow for %s unless it says otherwise', (type) => {
      for (const data of [null, {}, { failureBehavior: 'bogus' }]) {
        expect(getExternalEffectFailureBehavior(type, data)).toBe('fail-flow');
      }
    });
  });
});
