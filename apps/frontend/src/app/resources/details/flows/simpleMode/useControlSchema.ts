import { useEffect, useState } from 'react';
import { ResourceFlowNodeType } from '@attraccess/react-query-client';
import type { FlowOwner } from '../flowOwner';
import { useResolveFlowNodeSchema } from '../flowOwner';
import type { Property } from '../node/editor/property-input/index';

export interface ControlSchema {
  properties: Record<string, Property<unknown>>;
  required: string[];
}

/**
 * The settings the flow editor offers a device control node for what is chosen so far: the devices, the parts of the
 * device, its actions and the arguments of the action. The wizard asks for exactly what the canvas asks for.
 */
export function useControlSchema(owner: FlowOwner, config: Record<string, unknown>) {
  const resolve = useResolveFlowNodeSchema(owner);
  const [state, setState] = useState<{ key: string; schema: ControlSchema | null; failed: boolean }>({
    key: '',
    schema: null,
    failed: false,
  });
  const key = JSON.stringify(config);

  useEffect(() => {
    let current = true;
    resolve(ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL, JSON.parse(key))
      .then((resolved) => {
        const configSchema = resolved.configSchema as unknown as Partial<ControlSchema>;
        const schema = { properties: configSchema.properties ?? {}, required: configSchema.required ?? [] };
        if (current) setState({ key, schema, failed: false });
      })
      .catch(() => {
        if (current) setState({ key, schema: null, failed: true });
      });
    return () => {
      current = false;
    };
  }, [resolve, key]);

  return { schema: state.schema, isLoading: state.key !== key, hasFailed: state.failed && state.key === key };
}
